import { getDemoViewer, viewerName } from "../app/session";
import { FILE_DESCRIPTION_MAX_LENGTH, fileKind, type CustomerFileKind } from "../../domain/customers/files";
import { deleteEvidence, storeEvidence } from "../checklist/evidence";
import type { EvidenceRef } from "../checklist/types";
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

const MAX_FILES = 8;
const storageKey = (customerId: string) => `qualinutri-demo:docs:${customerId}`;

/**
 * Única porta de entrada dos documentos do cliente. Hoje a lista fica neste navegador;
 * com um servidor, troca-se só este arquivo e as telas continuam iguais.
 */
export function listCustomerDocuments(customerId: string): CustomerDocument[] {
  requirePermission("customers.documents", CustomerDocumentError);
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(storageKey(customerId)) ?? "[]");
    return Array.isArray(saved) ? (saved as CustomerDocument[]).map((file) => ({ ...file, kind: fileKind(file), description: file.description ?? "" })) : [];
  } catch {
    return [];
  }
}

/** Guarda, descreve e exclui arquivos da pasta do cliente e devolve a lista atualizada. */
export async function saveCustomerFiles(customerId: string, { added, described, removed }: CustomerFileChanges): Promise<CustomerDocument[]> {
  requirePermission("customers.documents", CustomerDocumentError);
  if (removed.length) requirePermission("customers.deleteFiles", CustomerDocumentError);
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
