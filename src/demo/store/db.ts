import { cleanWorkspaceEnabled } from "./mode";
import { emptyWorkspace } from "./empty";
import { buildSeed } from "../seed";
import { simulatedSaleIds } from "../seed/quotes";
import { emptyBanks } from "../erp/types";
import type { DemoTables } from "./types";
import { isoDate, today } from "./ids";
import { seedCash } from "../erp/cash";
import { ensureChat } from "../chat/seed";
import { SEED_VERSION, STORAGE_KEY } from "./format";

export { SEED_VERSION, STORAGE_KEY } from "./format";

const RETIRED_DISCOUNT_EXAMPLE = "Desconto de R$ 1,00 para arredondar o pedido #1131";

type Stored = { cleaned?: boolean; version: number; seededOn: string; tables: DemoTables };

let tables: DemoTables | null = null;
const listeners = new Set<() => void>();

function storage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch (error) {
    if (cleanWorkspaceEnabled) throw new Error("Limpeza interrompida para preservar seus dados. Não foi possível ler ou salvar a cópia de segurança.", { cause: error });
    return null;
  }
}

function load(): DemoTables | null {
  try {
    const raw = storage()?.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<Stored>;
    if (cleanWorkspaceEnabled && !parsed.cleaned) {
      // A cópia precisa ser gravada antes de substituir qualquer dado.
      const target = storage();
      if (!target) throw new Error("Armazenamento indisponível para criar a cópia de segurança.");
      const backup: Record<string, string> = { [STORAGE_KEY]: raw };
      const remove: string[] = [];
      for (let i = 0; i < target.length; i++) {
        const key = target.key(i);
        if (key && (key === "qualinutri-demo:historical-scenarios:v1" || key.startsWith("qualinutri-demo:docs:"))) {
          backup[key] = target.getItem(key) ?? "";
          remove.push(key);
        }
      }
      target.setItem("qualinutri-backup:before-cleanup", JSON.stringify(backup));
      const cleaned = emptyWorkspace(parsed.tables?.nutrition);
      target.setItem(STORAGE_KEY, JSON.stringify({ version: SEED_VERSION, cleaned: true, seededOn: isoDate(today()), tables: cleaned }));
      remove.forEach((key) => target.removeItem(key));
      return cleaned;
    }
    if (parsed.version !== SEED_VERSION || !parsed.tables || !Array.isArray(parsed.tables.customers)) return null;
    parsed.tables.erp.cash ??= cleanWorkspaceEnabled ? emptyWorkspace().erp.cash! : seedCash(new Date((parsed.seededOn ?? isoDate(today())) + "T12:00:00"));
    // Dados gravados antes destes campos: os fictícios seguem simulando pagamento; os reais, nunca.
    parsed.tables.erp.simulatedSales ??= cleanWorkspaceEnabled || parsed.cleaned ? [] : simulatedSaleIds(parsed.tables.quotes);
    // Exemplo retirado: desconto agora é liberado com senha na venda, não por esta fila.
    if (!parsed.cleaned) parsed.tables.erp.approvals = parsed.tables.erp.approvals.filter((item) => item.title !== RETIRED_DISCOUNT_EXAMPLE);
    if (cleanWorkspaceEnabled && !parsed.tables.erp.banks.length) parsed.tables.erp.banks = emptyBanks();
    return parsed.tables;
  } catch (error) {
    if (cleanWorkspaceEnabled) throw new Error("Limpeza interrompida para preservar seus dados. Não foi possível ler ou salvar a cópia de segurança.", { cause: error });
    return null;
  }
}

function save() {
  if (!tables) return;
  try {
    const stored: Stored = { cleaned: cleanWorkspaceEnabled, version: SEED_VERSION, seededOn: isoDate(today()), tables };
    const target = storage();
    if (!target && cleanWorkspaceEnabled) throw new Error("Armazenamento indisponível.");
    target?.setItem(STORAGE_KEY, JSON.stringify(stored));
  } catch (error) {
    if (cleanWorkspaceEnabled) throw new Error("Não foi possível salvar neste navegador. Confira o espaço disponível; os dados anteriores foram mantidos.", { cause: error });
    // Sem armazenamento (navegação privada, cota cheia): a demo segue em memória.
  }
}

function consumeResetParam(): boolean {
  try {
    if (typeof window === "undefined") return false;
    const url = new URL(window.location.href);
    if (url.searchParams.get("reset") !== "1") return false;
    url.searchParams.delete("reset");
    window.history.replaceState(null, "", url.toString());
    return true;
  } catch {
    return false;
  }
}

function notify() {
  for (const listener of [...listeners]) listener();
}

export const db = {
  read(): DemoTables {
    if (!tables) {
      tables = cleanWorkspaceEnabled ? load() : consumeResetParam() ? null : load();
      if (!tables) {
        tables = cleanWorkspaceEnabled ? emptyWorkspace() : buildSeed(today());
        if (!cleanWorkspaceEnabled) ensureChat(tables, today());
        save();
      } else if (!cleanWorkspaceEnabled && ensureChat(tables, today())) {
        save();
      }
    }
    return tables;
  },
  write(mutator: (current: DemoTables) => void): void {
    const previous = cleanWorkspaceEnabled ? structuredClone(db.read()) : null;
    try {
      mutator(db.read());
      save();
    } catch (error) {
      if (previous) tables = previous;
      throw error;
    }
    notify();
  },
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  },
  reset(): void {
    tables = cleanWorkspaceEnabled ? emptyWorkspace(db.read().nutrition) : buildSeed(today());
    if (!cleanWorkspaceEnabled) ensureChat(tables, today());
    save();
    notify();
  },
};

/** Espera curta para a tela mostrar "carregando" como no sistema real. */
export function simulateLatency<T>(value: T | (() => T)): Promise<T> {
  const resolve = () => (typeof value === "function" ? (value as () => T)() : value);
  const isTest = typeof import.meta !== "undefined" && import.meta.env?.MODE === "test";
  if (isTest) return Promise.resolve().then(resolve);
  const delay = 120 + Math.random() * 180;
  return new Promise((done, fail) => {
    setTimeout(() => {
      try { done(resolve()); } catch (error) { fail(error); }
    }, delay);
  });
}

/** Cópia profunda para não entregar à tela objetos que o banco local continua alterando. */
export function clone<T>(value: T): T {
  return structuredClone(value);
}
