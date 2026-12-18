import type { Json } from "../../types/database.types";
import { can } from "../../domain/access/permissions";
import { fileKind } from "../../domain/customers/files";
import { getDemoViewer } from "../app/session";
import { openEvidenceDatabase } from "../checklist/evidence";
import type { EvidenceRef } from "../checklist/types";
import { emptyCustomerBlocks, partyCustomer } from "../registrations/customer";
import { listLocalImports, listLocalParties, type ImportEntry } from "../registrations/storage";
import { isCustomer, type TgaParty } from "../registrations/tga";
import { prepareCloudWorkspace } from "../store/db";
import { SEED_VERSION, STORAGE_KEY } from "../store/format";
import { today } from "../store/ids";
import { buildSeed } from "../seed";
import { readLocal } from "../transfer/backup";
import type { DemoTables, Row } from "../store/types";
import { archive, sendCustomers, sendImport, sendParties, type CustomerToSend } from "./parties";
import { CloudError, cloudClient } from "./registrations";

/**
 * Primeiro acesso de cada aparelho no modo nuvem: manda ao Supabase o que estava guardado nele.
 * Os dados do aparelho nunca são apagados aqui, e repetir o envio não duplica nada.
 */

const SENT_KEY = "qualinutri-cloud:sent";
const DEVICE_KEY = "qualinutri-cloud:device";
const DOCS_PREFIX = "qualinutri-demo:docs:";

type LocalFile = EvidenceRef & { kind?: string; description?: string; addedAt?: string; addedBy?: string };
type Sent = { fingerprint: string; credit: boolean };

export type DeviceData = {
  fingerprint: string;
  local: Record<string, string>;
  parties: TgaParty[];
  imports: ImportEntry[];
  customers: CustomerToSend[];
  credit: { source_id: string; row: Row<"customer_credit"> }[];
  policy: Row<"credit_policy">["rules"] | null;
  documents: { source: string; file: LocalFile }[];
};

export type UploadProgress = { label: string; done: number; total: number };
export type UploadSummary = { created: number; merged: number; keptAside: number; suppliers: number; files: number; problems: { name: string; reason: string }[]; creditWaiting: number };

async function fingerprintOf(text: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function readSent(): Sent | null {
  try { return JSON.parse(localStorage.getItem(SENT_KEY) ?? "null") as Sent | null; } catch { return null; }
}

/** Ids criados neste navegador são uuid; os do sistema antigo, "tga:<empresa>:<código>". */
const isImported = (id: string) => id.startsWith("tga:");
/** Aberto mas nunca alterado conta como importado: não pode cobrir a edição feita em outro aparelho. */
const wasEdited = (customer: Row<"customers">) => !isImported(customer.id) || customer.updated_by !== null || customer.updated_at !== customer.created_at;

/** O que este aparelho tem para enviar; null quando já foi enviado ou não há nada. */
export async function findDeviceData(): Promise<DeviceData | null> {
  const local = readLocal(localStorage);
  const [parties, imports] = await Promise.all([listLocalParties(), listLocalImports()]);
  const stored = JSON.parse(local[STORAGE_KEY] ?? "null") as { version?: number; cleaned?: boolean; tables?: DemoTables } | null;
  if (stored?.tables && stored.version !== SEED_VERSION) throw new CloudError("Os dados deste aparelho são de uma versão diferente do sistema. Fale com o suporte antes de continuar: nada foi alterado.");
  const tables = stored?.tables;
  // Na demonstração, os exemplos são os clientes gerados pelo sistema (sempre com os mesmos ids);
  // os importados e os cadastrados à mão neste aparelho são reais.
  const examples = stored?.cleaned ? new Set<string>() : new Set(buildSeed(today()).customers.map((customer) => customer.id));
  const own = (tables?.customers ?? []).filter((customer) => !examples.has(customer.id));
  const rows = new Map<string, Row<"customers">>(parties.filter(isCustomer).map((party) => [party.id, partyCustomer(party)]));
  for (const customer of own) rows.set(customer.id, { ...emptyCustomerBlocks, ...customer });
  if (!rows.size && !parties.length && !(stored?.cleaned && (tables?.quotes.length || tables?.payables.length || tables?.erp.receipts?.length))) return null;

  const fingerprint = await fingerprintOf(JSON.stringify([local[STORAGE_KEY], Object.entries(local).filter(([key]) => key.startsWith(DOCS_PREFIX)), parties.map((party) => party.id), imports.map((entry) => entry.id)]));
  const credit = (tables?.customer_credit ?? []).filter((row) => rows.has(row.customer_id)).map((row) => ({ source_id: row.customer_id, row }));
  const policy = stored?.cleaned ? tables?.credit_policy?.rules ?? null : null;
  const sent = readSent();
  const canCredit = can(getDemoViewer(), "customers.creditLimit");
  if (sent?.fingerprint === fingerprint && (sent.credit || !canCredit)) return null;

  return {
    fingerprint, local, parties, imports, credit, policy,
    customers: [...rows.values()].map((customer) => ({
      source_id: customer.id, edited: wasEdited(customer), row: customer,
      properties: tables?.customer_properties.filter((item) => item.customer_id === customer.id && !item.delivery_address_id) ?? [],
      registrations: tables?.erp.ie.filter((item) => item.customerId === customer.id) ?? [],
    })),
    documents: [...rows.keys()].flatMap((source) => {
      const files = JSON.parse(local[DOCS_PREFIX + source] ?? "[]") as LocalFile[];
      return files.map((file) => ({ source, file }));
    }),
  };
}

async function readEvidence(): Promise<Map<string, Blob>> {
  const database = await openEvidenceDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const store = database.transaction("files").objectStore("files");
      const keys = store.getAllKeys(), values = store.getAll();
      values.onsuccess = () => resolve(new Map(keys.result.map((key, index) => [String(key), values.result[index] as Blob])));
      values.onerror = () => reject(new CloudError("Não foi possível ler os arquivos guardados neste aparelho."));
    });
  } finally {
    database.close();
  }
}

function deviceId() {
  const saved = localStorage.getItem(DEVICE_KEY);
  if (saved) return saved;
  const id = crypto.randomUUID();
  localStorage.setItem(DEVICE_KEY, id);
  return id;
}

/** Um arquivo da pasta do cliente. Devolve o motivo quando não dá para enviar. */
async function sendDocument(source: string, file: LocalFile, blob: Blob | undefined): Promise<string | null> {
  if (!blob) return "o arquivo não está mais neste aparelho";
  const type = blob.type || file.type;
  const { data, error } = await cloudClient().rpc("import_device_file", { p_source: source, p_file: { ...file, kind: fileKind(file), type, size: blob.size } as unknown as Json });
  if (error || !data?.[0]) return "o servidor não aceitou o registro do arquivo";
  const sent = await cloudClient().storage.from("customer-files").upload(data[0].storage_path, blob, { contentType: type });
  return sent.error && !/exist|duplicate/i.test(sent.error.message) ? "o servidor não aceitou o arquivo" : null;
}

export async function sendDeviceData(data: DeviceData, onProgress: (progress: UploadProgress) => void): Promise<UploadSummary> {
  const step = (label: string, total: number) => {
    let done = 0;
    onProgress({ label, done, total });
    return (count: number) => { done += count; onProgress({ label, done, total }); };
  };
  const evidence = await readEvidence();
  const folder = deviceId();

  // 1. Cópia completa, com o que ainda não tem tabela (vendas, financeiro, produção...).
  const documentIds = new Set(data.documents.map(({ file }) => file.id));
  const others = [...evidence].filter(([id]) => !documentIds.has(id));
  const copied = step("Guardando uma cópia completa deste aparelho", 1 + data.imports.length + others.length);
  await archive(`${folder}/${data.fingerprint}.json`, new Blob([JSON.stringify({ local: data.local, parties: data.parties })], { type: "application/json" }));
  copied(1);
  for (const entry of data.imports) { await sendImport(entry); copied(1); }
  for (const [id, blob] of others) { await archive(`${folder}/files/${id}`, blob); copied(1); }

  // 2. Clientes e fornecedores.
  const sent = await sendCustomers(data.customers, step("Enviando clientes", data.customers.length));
  await sendParties(data.parties, step("Enviando fornecedores e cadastros importados", data.parties.length));
  const names = new Map(data.customers.map((item) => [item.source_id, (item.row as Row<"customers">).legal_name]));
  const problems = sent.filter((item) => item.problem).map((item) => ({ name: names.get(item.source_id) || item.source_id, reason: item.problem! }));

  // 3. Crédito: só administradores.
  const canCredit = can(getDemoViewer(), "customers.creditLimit");
  if (canCredit && (data.credit.length || data.policy)) {
    step("Enviando o crédito dos clientes", data.credit.length);
    const { error } = await cloudClient().rpc("import_device_credit", { p_credit: data.credit as unknown as Json, ...(data.policy && { p_policy: data.policy }) });
    if (error) throw new CloudError("Não foi possível enviar o crédito dos clientes. Tente de novo.");
  }

  // 4. Fotos e documentos.
  const fileSent = step("Enviando fotos e documentos", data.documents.length);
  let files = 0;
  for (const { source, file } of data.documents) {
    const reason = await sendDocument(source, file, evidence.get(file.id));
    if (reason) {
      problems.push({ name: `${names.get(source) ?? "Cliente"}, arquivo ${file.name}`, reason });
      const blob = evidence.get(file.id);
      if (blob) await archive(`${folder}/files/${file.id}`, blob);
    } else files += 1;
    fileSent(1);
  }

  const ids = new Map(sent.flatMap((item) => item.customer_id && item.customer_id !== item.source_id ? [[item.source_id, item.customer_id] as const] : []));
  prepareCloudWorkspace(ids);
  const waiting = !canCredit && (data.credit.length > 0 || data.policy !== null);
  localStorage.setItem(SENT_KEY, JSON.stringify({ fingerprint: data.fingerprint, credit: !waiting } satisfies Sent));
  return {
    created: sent.filter((item) => item.created).length,
    merged: sent.filter((item) => item.customer_id && !item.created).length,
    keptAside: sent.filter((item) => item.kept_aside).length,
    suppliers: data.parties.filter((party) => party.kind !== "C").length,
    files, problems, creditWaiting: waiting ? Math.max(1, data.credit.length) : 0,
  };
}
