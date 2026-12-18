import { openEvidenceDatabase } from "../checklist/evidence";
import { openRegistrationDatabase } from "../registrations/storage";
import { emptyWorkspace } from "../store/empty";
import { SEED_VERSION, STORAGE_KEY } from "../store/format";

const FORMAT = "qualinutri-transferencia";
const VERSION = 1;
const MAX_BYTES = 128 * 1024 * 1024;
const CLEANUP_KEY = "qualinutri-backup:before-cleanup";
const SCENARIO_KEY = "qualinutri-demo:historical-scenarios:v1";
const DOCS_PREFIX = "qualinutri-demo:docs:";

type LocalValues = Record<string, string>;
type Row = Record<string, unknown> & { id: string };
type FileData = { type: string; base64: string };
type ImportRow = Row & { file: FileData };
type EvidenceRow = { id: string; file: FileData };
type Backup = {
  format: typeof FORMAT;
  version: typeof VERSION;
  local: LocalValues;
  parties: Row[];
  imports: ImportRow[];
  evidence: EvidenceRow[];
};

const localKeyAllowed = (key: string) =>
  key === STORAGE_KEY || key === CLEANUP_KEY || key === SCENARIO_KEY ||
  (key.startsWith(DOCS_PREFIX) && key.length > DOCS_PREFIX.length);

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** Tudo o que o sistema guarda como dado neste navegador, sem as preferências de tela. */
export function readLocal(storage: Storage): LocalValues {
  const result: LocalValues = {};
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (!key || !localKeyAllowed(key)) continue;
    const value = storage.getItem(key);
    if (value !== null) result[key] = value;
  }
  return result;
}

function parseSafe(text: string): unknown {
  return JSON.parse(text, (key, value) => {
    if (key === "__proto__") throw new Error("A cópia contém um campo não permitido.");
    return value;
  });
}

function parseWorkspace(text: string) {
  const value = parseSafe(text);
  if (!record(value) || value.version !== SEED_VERSION || !record(value.tables)) {
    throw new Error("A versão dos registros da cópia não é compatível com esta demo.");
  }
  const tables = value.tables;
  const expected = emptyWorkspace();
  for (const [key, initial] of Object.entries(expected)) {
    const actual = tables[key];
    if (key === "nutrition" && actual === undefined) continue;
    if ((Array.isArray(initial) && !Array.isArray(actual)) ||
      (!Array.isArray(initial) && !record(actual))) {
      throw new Error("A cópia tem uma área de trabalho incompleta.");
    }
  }
  return { ...value, cleaned: value.cleaned, tables };
}

function isPristine(text: string) {
  try {
    const value = parseWorkspace(text);
    const expected = emptyWorkspace();
    const profiles = value.tables.profiles;
    const settings = value.tables.pallet_settings;
    if (!Array.isArray(profiles) || !record(profiles[0]) || !record(settings) ||
      typeof profiles[0].createdAt !== "string" || typeof settings.updated_at !== "string") return false;
    expected.profiles[0].createdAt = profiles[0].createdAt;
    expected.pallet_settings.updated_at = settings.updated_at;
    // Áreas vazias gravadas antes de Sicoob e Itaú virem cadastrados continuam sendo vazias.
    const erp = value.tables.erp;
    if (record(erp) && Array.isArray(erp.banks) && erp.banks.length === 0) expected.erp.banks = [];
    return value.cleaned === true && JSON.stringify(expected) === JSON.stringify(value.tables);
  } catch {
    return false;
  }
}

const failedStorage = () => new Error("Não foi possível acessar os arquivos no navegador. Verifique o espaço e feche outras abas da demo.");

async function readDatabase(open: () => Promise<IDBDatabase>, stores: string[]) {
  const db = await open();
  try {
    return await new Promise<{ keys: IDBValidKey[]; values: unknown[] }[]>((resolve, reject) => {
      const tx = db.transaction(stores, "readonly");
      const requests = stores.map(name => {
        const store = tx.objectStore(name);
        return { keys: store.getAllKeys(), values: store.getAll() };
      });
      tx.onabort = () => reject(failedStorage());
      tx.oncomplete = () => resolve(requests.map(r => ({ keys: r.keys.result, values: r.values.result })));
    });
  } finally {
    db.close();
  }
}

async function packFile(file: unknown): Promise<FileData> {
  if (!(file instanceof Blob) || file.size > MAX_BYTES * 0.75) throw new Error("Arquivo local inválido ou grande demais para esta cópia.");
  const data = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(failedStorage());
    reader.onload = () => resolve(String(reader.result));
    reader.readAsDataURL(file);
  });
  return { type: file.type, base64: data.slice(data.indexOf(",") + 1) };
}

function unpackFile(value: unknown): Blob {
  if (!record(value) || typeof value.type !== "string" || typeof value.base64 !== "string") {
    throw new Error("A cópia contém um arquivo inválido.");
  }
  const binary = atob(value.base64);
  return new Blob([Uint8Array.from(binary, char => char.charCodeAt(0))], { type: value.type });
}

function rows(value: unknown): Row[] {
  if (!Array.isArray(value)) throw new Error("A cópia está incompleta.");
  const ids = new Set<string>();
  return value.map(row => {
    if (!record(row) || typeof row.id !== "string" || !row.id || ids.has(row.id)) {
      throw new Error("A cópia contém registros sem identificação válida ou repetidos.");
    }
    ids.add(row.id);
    return row as Row;
  });
}

async function readFiles() {
  const [[{ values: parties }, { values: originalImports }], [{ keys: evidenceIds, values: evidenceFiles }]] = await Promise.all([
    readDatabase(openRegistrationDatabase, ["parties", "imports"]),
    readDatabase(openEvidenceDatabase, ["files"]),
  ]);
  const imports: ImportRow[] = [];
  const evidence: EvidenceRow[] = [];
  let encodedSize = 0;
  const pack = async (blob: unknown) => {
    const file = await packFile(blob);
    encodedSize += file.base64.length;
    if (encodedSize > MAX_BYTES) throw new Error("Os arquivos locais excedem o limite de 128 MiB por cópia.");
    return file;
  };
  for (const row of rows(originalImports)) imports.push({ ...row, file: await pack(row.file) });
  for (const [index, id] of evidenceIds.entries()) {
    if (typeof id !== "string" || !id) throw failedStorage();
    evidence.push({ id, file: await pack(evidenceFiles[index]) });
  }
  return { parties: rows(parties), imports, evidence };
}

function inventorySummary(local: LocalValues, parties: Row[]) {
  const inspect = (text: unknown) => {
    if (typeof text !== "string") return null;
    try {
      return parseSafe(text);
    } catch {
      return null;
    }
  };
  const countProducts = (source: unknown) => {
    const tables = record(source) && source.tables;
    const catalog = record(tables) && tables.catalog;
    return record(catalog) && Array.isArray(catalog.products) ? catalog.products.length : 0;
  };
  const workspace = inspect(local[STORAGE_KEY]);
  const archived = inspect(local[CLEANUP_KEY]);
  const archivedWorkspace = record(archived) && archived[STORAGE_KEY];
  const tables = record(workspace) && workspace.tables;
  return {
    localCustomers: record(tables) && Array.isArray(tables.customers) ? tables.customers.length : 0,
    importedCustomers: parties.filter(row => row.kind === "C" || row.kind === "A").length,
    suppliers: parties.filter(row => row.kind === "F" || row.kind === "A").length,
    products: countProducts(workspace),
    archivedProducts: countProducts(inspect(archivedWorkspace)),
  };
}

export async function exportBackup() {
  const backup: Backup = { format: FORMAT, version: VERSION, local: readLocal(localStorage), ...await readFiles() };
  const file = new Blob([JSON.stringify(backup)], { type: "application/json" });
  if (file.size > MAX_BYTES) throw new Error("A cópia excede o limite de 128 MiB.");
  return { file, summary: inventorySummary(backup.local, backup.parties) };
}

async function addRows(open: () => Promise<IDBDatabase>, inserts: { store: string; rows: Row[]; outOfLineKeys?: boolean }[]) {
  if (inserts.every(entry => entry.rows.length === 0)) return;
  const db = await open();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(inserts.map(entry => entry.store), "readwrite");
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(failedStorage());
      try {
        for (const entry of inserts) {
          const store = tx.objectStore(entry.store);
          for (const row of entry.rows) {
            if (entry.outOfLineKeys) store.add(row.file, row.id);
            else store.add(row);
          }
        }
      } catch {
        tx.abort();
      }
    });
  } finally {
    db.close();
  }
}

const conflict = () => new Error("Este navegador já tem dados diferentes neste endereço. A restauração foi interrompida para evitar sobrescrever registros.");

function missingRows(incoming: Row[], current: Row[]) {
  const byId = new Map(incoming.map(row => [row.id, row]));
  for (const row of current) if (JSON.stringify(byId.get(row.id)) !== JSON.stringify(row)) throw conflict();
  const existing = new Set(current.map(row => row.id));
  return incoming.filter(row => !existing.has(row.id));
}

export async function restoreBackup(file: File) {
  if (file.size > MAX_BYTES) throw new Error("A cópia excede o limite de 128 MiB.");
  const backup = parseSafe(await file.text());
  if (!record(backup) || backup.format !== FORMAT || backup.version !== VERSION || !record(backup.local)) {
    throw new Error("Selecione uma cópia gerada pela ferramenta de transferência do Qualinutri.");
  }
  const values: LocalValues = {};
  for (const [key, text] of Object.entries(backup.local)) {
    if (!localKeyAllowed(key) || typeof text !== "string") throw new Error("A cópia contém dados locais não permitidos.");
    if (key === STORAGE_KEY) values[key] = JSON.stringify({ ...parseWorkspace(text), cleaned: true });
    else {
      const value = parseSafe(text);
      if (key === CLEANUP_KEY ? !record(value) : !Array.isArray(value)) throw new Error("A cópia contém dados locais inválidos.");
      values[key] = text;
    }
  }
  const parties = rows(backup.parties);
  if (parties.some(row => typeof row.name !== "string" || typeof row.code !== "string" ||
    typeof row.document !== "string" || !["C", "F", "A"].includes(String(row.kind)))) {
    throw new Error("A cópia contém cadastros inválidos.");
  }
  const imports = rows(backup.imports);
  const evidence = rows(backup.evidence);
  const currentFiles = await readFiles();
  const currentLocal = readLocal(localStorage);
  for (const [key, existing] of Object.entries(currentLocal)) {
    if (values[key] !== existing && !(key === STORAGE_KEY && isPristine(existing))) throw conflict();
  }
  // Prepare every file before writing. Repeating the same backup resumes an interrupted restore.
  const importsToAdd = missingRows(imports, currentFiles.imports).map(row => ({ ...row, file: unpackFile(row.file) }));
  const evidenceToAdd = missingRows(evidence, currentFiles.evidence).map(row => ({ id: row.id, file: unpackFile(row.file) }));
  const partiesToAdd = missingRows(parties, currentFiles.parties);
  try {
    await addRows(openRegistrationDatabase, [{ store: "parties", rows: partiesToAdd }, { store: "imports", rows: importsToAdd }]);
    await addRows(openEvidenceDatabase, [{ store: "files", rows: evidenceToAdd, outOfLineKeys: true }]);
    if (JSON.stringify(readLocal(localStorage)) !== JSON.stringify(currentLocal)) throw conflict();

    const written: string[] = [];
    try {
      for (const [key, value] of Object.entries(values)) {
        if (value === currentLocal[key]) continue;
        localStorage.setItem(key, value);
        written.push(key);
      }
    } catch (error) {
      for (const key of written.reverse()) {
        if (localStorage.getItem(key) !== values[key]) continue;
        const previous = currentLocal[key];
        if (previous === undefined) localStorage.removeItem(key);
        else localStorage.setItem(key, previous);
      }
      throw error;
    }
  } catch (error) {
    throw new Error("Restauração incompleta. Guarde a cópia, feche outras abas e tente novamente com o mesmo arquivo. Os cadastros existentes não foram sobrescritos.", { cause: error });
  }
  return { ...inventorySummary(values, parties), imports: imports.length, evidence: evidence.length };
}
