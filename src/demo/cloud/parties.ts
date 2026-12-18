import type { Json } from "../../types/database.types";
import { partyCustomer } from "../registrations/customer";
import type { ImportEntry } from "../registrations/storage";
import { isCustomer, type TgaParty } from "../registrations/tga";
import { CloudError, cloudClient, refreshAfterSave } from "./registrations";

/** Clientes e fornecedores do sistema antigo, guardados no Supabase. */

const PAGE = 500;
const ARCHIVE = "device-archive";
/** A linha original completa (raw) é grande: vem só ao abrir a ficha. */
const COLUMNS = "id,company,code,kind,name,trade_name,document,registration,street,district,city,state,postal_code,phone,phone_secondary,email,source_file,imported_at,active";

let cached: Promise<TgaParty[]> | null = null;
export const forgetParties = () => { cached = null; };

async function fetchParties(): Promise<TgaParty[]> {
  const parties: TgaParty[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await cloudClient().from("registration_parties").select(COLUMNS).order("id").range(from, from + PAGE - 1);
    if (error || !data) throw new CloudError("Não foi possível carregar os clientes e fornecedores importados.");
    parties.push(...data.map((row) => ({
      id: row.id, company: row.company, code: row.code, kind: row.kind as TgaParty["kind"], name: row.name, tradeName: row.trade_name, document: row.document,
      registration: row.registration, street: row.street, district: row.district, city: row.city, state: row.state, postalCode: row.postal_code,
      phone: row.phone, phoneSecondary: row.phone_secondary, email: row.email, raw: "", sourceFile: row.source_file, importedAt: row.imported_at, active: row.active,
    })));
    if (data.length < PAGE) return parties;
  }
}

export function listParties(): Promise<TgaParty[]> {
  if (!cached) {
    const request = fetchParties();
    request.catch(() => { if (cached === request) cached = null; });
    cached = request;
  }
  return cached.then((parties) => [...parties]);
}

export async function partyRaw(id: string): Promise<string> {
  const { data, error } = await cloudClient().from("registration_parties").select("raw").eq("id", id).maybeSingle();
  if (error || !data) throw new CloudError();
  return data.raw;
}

export async function listImports(): Promise<Omit<ImportEntry, "file">[]> {
  const { data, error } = await cloudClient().from("registration_imports").select("id,file_name,imported_at,party_count").order("imported_at");
  if (error || !data) throw new CloudError("Não foi possível ler o histórico de importações.");
  return data.map((row) => ({ id: row.id, fileName: row.file_name, importedAt: row.imported_at, count: row.party_count }));
}

export async function originalImport(id: string): Promise<Pick<ImportEntry, "fileName" | "file">> {
  const [{ data: entry }, { data: file }] = await Promise.all([
    cloudClient().from("registration_imports").select("file_name").eq("id", id).maybeSingle(),
    cloudClient().storage.from(ARCHIVE).download(`imports/${id}`),
  ]);
  if (!entry || !file) throw new CloudError("Arquivo original não disponível. Só administradores podem baixá-lo.");
  return { fileName: entry.file_name, file };
}

/** Envia sem trocar o que já existe. Um arquivo repetido é o mesmo arquivo: o nome dele vem do conteúdo. */
export async function archive(path: string, file: Blob): Promise<void> {
  const { error } = await cloudClient().storage.from(ARCHIVE).upload(path, file, { contentType: file.type || "application/octet-stream" });
  if (error && !/exist|duplicate/i.test(error.message)) throw new CloudError("Não foi possível guardar a cópia dos dados no servidor. Confira a internet e tente de novo.");
}

/** Grava os cadastros que ainda não existem e devolve quantos entraram. */
export async function sendParties(parties: TgaParty[], onSent: (count: number) => void = () => undefined): Promise<number> {
  let added = 0;
  for (let from = 0; from < parties.length; from += 200) {
    const rows = parties.slice(from, from + 200).map((party) => ({
      id: party.id, company: party.company, code: party.code, kind: party.kind, name: party.name, trade_name: party.tradeName, document: party.document,
      registration: party.registration, street: party.street, district: party.district, city: party.city, state: party.state, postal_code: party.postalCode,
      phone: party.phone, phone_secondary: party.phoneSecondary, email: party.email, raw: party.raw, source_file: party.sourceFile,
      ...(party.importedAt && { imported_at: party.importedAt }), active: party.active,
    }));
    const { data, error } = await cloudClient().from("registration_parties").upsert(rows, { onConflict: "id", ignoreDuplicates: true }).select("id");
    if (error || !data) throw new CloudError("Não foi possível enviar os clientes e fornecedores importados.");
    added += data.length;
    onSent(rows.length);
  }
  forgetParties();
  return added;
}

export async function sendImport(entry: ImportEntry): Promise<void> {
  await archive(`imports/${entry.id}`, entry.file);
  const { error } = await cloudClient().from("registration_imports")
    .upsert({ id: entry.id, file_name: entry.fileName, imported_at: entry.importedAt, party_count: entry.count }, { onConflict: "id", ignoreDuplicates: true });
  if (error) throw new CloudError("Não foi possível registrar o arquivo importado.");
}

export type SentCustomer = { source_id: string; customer_id: string | null; code: string | null; created: boolean; kept_aside: boolean; problem: string | null };
export type CustomerToSend = { source_id: string; edited: boolean; row: unknown; properties?: unknown[]; registrations?: unknown[] };

/** Envia clientes em lotes; o banco junta os repetidos e devolve o que aconteceu com cada um. */
export async function sendCustomers(customers: CustomerToSend[], onSent: (count: number) => void = () => undefined): Promise<SentCustomer[]> {
  const sent: SentCustomer[] = [];
  for (let from = 0; from < customers.length; from += 100) {
    const batch = customers.slice(from, from + 100);
    const { data, error } = await cloudClient().rpc("import_device_customers", { p_customers: batch as unknown as Json });
    if (error || !data) throw new CloudError("Não foi possível enviar os clientes. Confira a internet e tente de novo.");
    sent.push(...data);
    onSent(batch.length);
  }
  return sent;
}

export async function importParties(parties: TgaParty[], file: File, hash: string): Promise<{ added: number; skipped: number }> {
  const importedAt = new Date().toISOString();
  const known = new Set((await listParties()).map((party) => party.id));
  const fresh = parties.filter((party) => !known.has(party.id)).map((party) => ({ ...party, importedAt }));
  // Os clientes primeiro: se algo falhar no meio, repetir o mesmo arquivo completa o que faltou.
  const sent = await sendCustomers(fresh.filter(isCustomer).map((party) => ({ source_id: party.id, edited: false, row: partyCustomer(party) })));
  const problems = sent.filter((item) => item.problem);
  const added = await sendParties(fresh.filter((party) => !problems.some((item) => item.source_id === party.id)));
  await sendImport({ id: hash, fileName: file.name, importedAt, count: parties.length, file });
  await refreshAfterSave();
  if (problems.length) throw new CloudError(`${added} cadastros entraram e ${problems.length} não puderam ser gravados. O primeiro foi o código ${problems[0].source_id.split(":").at(-1)}: ${problems[0].problem}`);
  return { added, skipped: parties.length - added };
}
