import { getDemoViewer, viewerName } from "../app/session";
import { FILE_DESCRIPTION_MAX_LENGTH, fileKind, FILES_WARNING, type CustomerFileKind } from "../../domain/customers/files";
import { deleteEvidence, loadEvidence, shrinkImage, storeEvidence } from "../checklist/evidence";
import type { EvidenceRef } from "../checklist/types";
import { cloudClient } from "../cloud/registrations";
import { newId } from "../store/ids";
import { cloudWorkspaceEnabled } from "../store/mode";
import { nowIso, requirePermission } from "./common";

/** Arquivo da pasta do cliente. Os anexados antes deste registro não têm autor nem data. */
export type CustomerDocument = EvidenceRef & { kind: CustomerFileKind; description: string; addedAt?: string; addedBy?: string; addedById?: string };

/** O que mudou na pasta: só as diferenças, para não apagar o que outra tela guardou nesse meio-tempo. */
export type CustomerFileChanges = {
  added: { file: File; kind: CustomerFileKind; description: string }[];
  /** Descrição nova de cada arquivo já guardado, pelo id. */
  described: Record<string, string>;
  removed: string[];
};

export class CustomerDocumentError extends Error {
  constructor(message = "Não foi possível abrir os documentos do cliente.") {
    super(message);
    this.name = "CustomerDocumentError";
  }
}

/** Onde os arquivos ficam, para quem vai anexar documentos pessoais. */
export const filesNotice = cloudWorkspaceEnabled
  ? "Os arquivos ficam guardados no servidor e só abrem para quem entra no sistema com acesso ao cadastro."
  : FILES_WARNING;

const MAX_FILES = 8;
const storageKey = (customerId: string) => `qualinutri-demo:docs:${customerId}`;

/**
 * Única porta de entrada dos documentos do cliente. Sem servidor, a lista fica neste navegador;
 * no modo nuvem, vale a última lista buscada por loadCustomerDocuments.
 */
export function listCustomerDocuments(customerId: string): CustomerDocument[] {
  requirePermission("customers.documents", CustomerDocumentError);
  if (cloudWorkspaceEnabled) return cloudFiles.get(customerId) ?? [];
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(storageKey(customerId)) ?? "[]");
    return Array.isArray(saved) ? (saved as CustomerDocument[]).map((file) => ({ ...file, kind: fileKind(file), description: file.description ?? "" })) : [];
  } catch {
    return [];
  }
}

const BUCKET = "customer-files";
const cloudFiles = new Map<string, CustomerDocument[]>();

/** Busca a pasta do cliente. No modo nuvem, chame antes de mostrar listCustomerDocuments. */
export async function loadCustomerDocuments(customerId: string): Promise<CustomerDocument[]> {
  if (!cloudWorkspaceEnabled) return listCustomerDocuments(customerId);
  requirePermission("customers.documents", CustomerDocumentError);
  const { data, error } = await cloudClient().from("customer_files").select("*").eq("customer_id", customerId).order("added_at").order("id");
  if (error || !data) throw new CustomerDocumentError();
  const files = data.map((row): CustomerDocument => ({
    id: row.id, name: row.name, type: row.mime_type, size: row.size_bytes, kind: row.kind as CustomerFileKind, description: row.description ?? "",
    addedAt: row.added_at, addedBy: row.added_by_name, addedById: row.added_by ?? undefined,
  }));
  cloudFiles.set(customerId, files);
  return files;
}

/** Conteúdo de um arquivo da pasta; null quando não está disponível. */
export async function openCustomerDocument(id: string): Promise<Blob | null> {
  if (!cloudWorkspaceEnabled) return loadEvidence(id);
  const customerId = [...cloudFiles].find(([, files]) => files.some((file) => file.id === id))?.[0];
  if (!customerId) return null;
  const { data } = await cloudClient().storage.from(BUCKET).download(`${customerId}/${id}`);
  return data;
}

async function saveInCloud(customerId: string, { added, described, removed }: CustomerFileChanges): Promise<CustomerDocument[]> {
  const client = cloudClient();
  const text = (value: string) => value.trim().slice(0, FILE_DESCRIPTION_MAX_LENGTH) || null;
  const failed: string[] = [];
  for (const item of added) {
    const blob = await shrinkImage(item.file);
    const id = newId();
    const type = blob.type || item.file.type;
    // O registro vem antes do arquivo: o armazenamento só aceita arquivo que já tem dono.
    const { error } = await client.from("customer_files").insert({ id, customer_id: customerId, kind: item.kind, name: item.file.name, description: text(item.description), mime_type: type, size_bytes: blob.size });
    const sent = error ? { error } : await client.storage.from(BUCKET).upload(`${customerId}/${id}`, blob, { contentType: type });
    if (!sent.error) continue;
    failed.push(item.file.name);
    // Sem o arquivo, o registro não serve. Só quem pode excluir consegue retirá-lo; para os demais ele aparece como indisponível.
    if (!error) await client.from("customer_files").delete().eq("id", id);
  }
  for (const [id, description] of Object.entries(described)) {
    const { error } = await client.from("customer_files").update({ description: text(description) }).eq("id", id);
    if (error) failed.push("descrição");
  }
  if (removed.length) {
    // Primeiro o arquivo: sem o registro, ninguém mais o encontraria para apagar.
    const { error } = await client.storage.from(BUCKET).remove(removed.map((id) => `${customerId}/${id}`));
    const { error: rowsError } = error ? { error } : await client.from("customer_files").delete().in("id", removed);
    if (rowsError) failed.push("exclusão");
  }
  const files = await loadCustomerDocuments(customerId);
  if (failed.length) throw new CustomerDocumentError(`Não foi possível gravar: ${failed.join(", ")}. Abra o cadastro e tente de novo.`);
  return files;
}

/** Guarda, descreve e exclui arquivos da pasta do cliente e devolve a lista atualizada. */
export async function saveCustomerFiles(customerId: string, { added, described, removed }: CustomerFileChanges): Promise<CustomerDocument[]> {
  requirePermission("customers.documents", CustomerDocumentError);
  if (removed.length) requirePermission("customers.deleteFiles", CustomerDocumentError);
  if (cloudWorkspaceEnabled) return saveInCloud(customerId, { added, described, removed });
  const text = (value: string) => value.trim().slice(0, FILE_DESCRIPTION_MAX_LENGTH);
  const author = { addedAt: nowIso(), addedBy: viewerName(), addedById: getDemoViewer().id };
  const stored: CustomerDocument[] = [];
  try {
    for (const item of added) {
      const ref = await storeEvidence(item.file, { required: true });
      stored.push({ ...ref, ...author, kind: item.kind, description: text(item.description) });
    }
    const next = [
      ...listCustomerDocuments(customerId).filter((file) => !removed.includes(file.id)).map((file) => file.id in described ? { ...file, description: text(described[file.id]) } : file),
      ...stored,
    ];
    localStorage.setItem(storageKey(customerId), JSON.stringify(next));
    await Promise.all(removed.map(deleteEvidence));
    return next;
  } catch {
    // Nada entra na lista pela metade.
    await Promise.all(stored.map((file) => deleteEvidence(file.id)));
    throw new CustomerDocumentError("Não foi possível guardar os arquivos neste navegador. Confira o espaço disponível.");
  }
}

/** Anexa arquivos direto na pasta, sem passar pelo cadastro (página de Crédito). */
export async function addCustomerDocuments(customerId: string, files: File[]): Promise<CustomerDocument[]> {
  requirePermission("customers.documents", CustomerDocumentError);
  if (files.length > MAX_FILES) throw new CustomerDocumentError(`Anexe até ${MAX_FILES} arquivos por vez.`);
  return saveCustomerFiles(customerId, { added: files.map((file) => ({ file, kind: fileKind(file), description: "" })), described: {}, removed: [] });
}
