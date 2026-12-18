import { cloudWorkspaceEnabled } from "../store/mode";
import * as cloud from "../cloud/parties";
import type { TgaParty, TgaPreview } from "./tga";

export type ImportEntry = { id: string; fileName: string; importedAt: string; count: number; file: Blob };
const databaseName = "qualinutri-registrations-v1";
export { open as openRegistrationDatabase };
function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(databaseName, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore("parties", { keyPath: "id" });
      request.result.createObjectStore("imports", { keyPath: "id" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(new Error("Não foi possível abrir o armazenamento dos cadastros."));
    request.onblocked = () => reject(new Error("Feche outras abas do sistema e tente novamente."));
  });
}
export async function listParties(): Promise<TgaParty[]> {
  return cloudWorkspaceEnabled ? cloud.listParties() : listLocalParties();
}
/** Cadastros importados guardados neste navegador. */
export async function listLocalParties(): Promise<TgaParty[]> {
  // Unit tests and non-browser runtimes have no imported directory.
  if (typeof indexedDB === "undefined") return [];
  const database = await open();
  return new Promise((resolve, reject) => {
    const tx = database.transaction("parties", "readonly");
    const request = tx.objectStore("parties").getAll();
    tx.oncomplete = () => { database.close(); resolve(request.result as TgaParty[]); };
    tx.onerror = () => { database.close(); reject(new Error("Não foi possível ler os cadastros importados.")); };
  });
}
export async function listImports(): Promise<Omit<ImportEntry, "file">[]> {
  if (cloudWorkspaceEnabled) return cloud.listImports();
  return (await listLocalImports()).map(({ file: _file, ...meta }) => meta);
}
/** Arquivos originais guardados neste navegador. */
export async function listLocalImports(): Promise<ImportEntry[]> {
  if (typeof indexedDB === "undefined") return [];
  const database = await open();
  return new Promise((resolve, reject) => {
    const tx = database.transaction("imports", "readonly");
    const request = tx.objectStore("imports").getAll();
    tx.oncomplete = () => { database.close(); resolve(request.result as ImportEntry[]); };
    tx.onerror = () => { database.close(); reject(new Error("Falha ao ler o histórico de importações.")); };
  });
}
export async function importParties(preview: TgaPreview, file: File, hash: string): Promise<{ added: number; skipped: number }> {
  if (cloudWorkspaceEnabled) return cloud.importParties(preview.parties, file, hash);
  const database = await open();
  return new Promise((resolve, reject) => {
    const tx = database.transaction(["parties", "imports"], "readwrite");
    const store = tx.objectStore("parties");
    const now = new Date().toISOString();
    let added = 0, skipped = 0;
    for (const row of preview.parties) {
      const request = store.get(row.id);
      request.onsuccess = () => {
        if (request.result) skipped++;
        else { store.add({ ...row, importedAt: now }); added++; }
      };
    }
    const imports = tx.objectStore("imports");
    const previous = imports.get(hash);
    previous.onsuccess = () => { if (!previous.result) imports.add({ id: hash, fileName: file.name, importedAt: now, count: preview.parties.length, file }); };
    tx.oncomplete = () => { database.close(); resolve({ added, skipped }); };
    tx.onabort = () => { database.close(); reject(new Error("A importação não foi salva. Confira o espaço do navegador; os cadastros anteriores foram mantidos.")); };
    tx.onerror = () => { /* onabort reports the rolled-back transaction */ };
  });
}
export async function saveParty(party: TgaParty): Promise<void> {
  const database = await open();
  return new Promise((resolve, reject) => {
    const tx = database.transaction("parties", "readwrite");
    tx.objectStore("parties").put(party);
    tx.oncomplete = () => { database.close(); resolve(); };
    tx.onabort = () => { database.close(); reject(new Error("Não foi possível salvar o cadastro.")); };
  });
}
export async function originalImport(id: string): Promise<Pick<ImportEntry, "fileName" | "file">> {
  if (cloudWorkspaceEnabled) return cloud.originalImport(id);
  const database = await open();
  return new Promise((resolve, reject) => {
    const tx = database.transaction("imports", "readonly"), request = tx.objectStore("imports").get(id);
    tx.oncomplete = () => { database.close(); request.result ? resolve(request.result) : reject(new Error("Arquivo original não encontrado.")); };
    tx.onerror = () => { database.close(); reject(new Error("Não foi possível recuperar o arquivo original.")); };
  });
}
