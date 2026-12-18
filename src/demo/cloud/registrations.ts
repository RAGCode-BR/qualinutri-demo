import { supabase } from "../../lib/supabase";
import type { Database } from "../../types/database.types";
import type { IeStatus } from "../erp/types";
import { db } from "../store/db";
import type { DemoTables, Row } from "../store/types";

/**
 * Cadastro de clientes lido do Supabase para a memória. As telas continuam lendo as tabelas locais;
 * este arquivo as preenche ao entrar e busca, de tempos em tempos, o que mudou em outros aparelhos.
 */

type DbRow<T extends keyof Database["public"]["Tables"]> = Database["public"]["Tables"][T]["Row"];
type Changed = { changed_at: string };

const PAGE = 500;
/** Gravações que terminam fora de ordem ainda entram na próxima busca. */
const OVERLAP_MS = 30_000;

export class CloudError extends Error {
  constructor(message = "Não foi possível falar com o servidor. Confira a internet e tente de novo.") {
    super(message);
    this.name = "CloudError";
  }
}

export function cloudClient() {
  if (!supabase) throw new CloudError("O sistema está sem conexão com o servidor. Contate o administrador.");
  return supabase;
}

/** Última versão recebida de cada linha, para não redesenhar a tela à toa. */
const seen = new Map<string, string>();
/** Alteração mais nova já recebida e quando ela chegou a este aparelho. */
let newest: { changedAt: string; receivedAt: number } | null = null;

/** Logo depois de uma novidade, a busca recua um pouco; passado esse tempo, pede só o que for mais novo. */
function searchFrom(): string | null {
  if (!newest) return null;
  return Date.now() - newest.receivedAt > OVERLAP_MS ? newest.changedAt : new Date(Date.parse(newest.changedAt) - OVERLAP_MS).toISOString();
}

async function pages<T>(request: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await request(from, from + PAGE - 1);
    if (error || !data) throw new CloudError();
    rows.push(...data);
    if (data.length < PAGE) return rows;
  }
}

async function fetchChanges(after: string | null) {
  const client = cloudClient();
  const from = after ?? "-infinity";
  const [customers, properties, credit, registrations, policy, team] = await Promise.all([
    pages<DbRow<"customers">>((a, b) => client.from("customers").select("*").gt("changed_at", from).order("id").range(a, b)),
    pages<DbRow<"customer_properties">>((a, b) => client.from("customer_properties").select("*").gt("changed_at", from).order("id").range(a, b)),
    pages<DbRow<"customer_credit">>((a, b) => client.rpc("list_customer_credit", after ? { p_since: after } : {}).range(a, b)),
    pages<DbRow<"customer_state_registrations">>((a, b) => client.from("customer_state_registrations").select("*").gt("changed_at", from).order("customer_id").order("registration").range(a, b)),
    // Só administradores leem; para os demais, vem vazio.
    client.from("credit_policy").select("*").maybeSingle(),
    client.rpc("list_team"),
  ]);
  if (policy.error || team.error || !team.data) throw new CloudError();
  return { customers, properties, credit, registrations, policy: policy.data, team: team.data };
}

function upsert<T>(list: T[], rows: T[], keyOf: (row: T) => string) {
  if (!rows.length) return list;
  const merged = new Map(list.map((row) => [keyOf(row), row]));
  for (const row of rows) merged.set(keyOf(row), row);
  return [...merged.values()];
}

function fresh<T extends Changed>(table: string, rows: T[], keyOf: (row: T) => string): T[] {
  return rows.filter((row) => {
    const key = `${table}:${keyOf(row)}`;
    if (seen.get(key) === row.changed_at) return false;
    seen.set(key, row.changed_at);
    return true;
  });
}

function applyTeam(tables: DemoTables, team: { id: string; name: string; role: string; active: boolean }[]) {
  const known = new Set(team.map((person) => person.id));
  const next = [
    ...team.map((person) => ({ id: person.id, login: person.name, displayName: person.name, role: person.role as DemoTables["profiles"][number]["role"], active: person.active, mustChangePassword: false, createdAt: "" })),
    ...tables.profiles.filter((profile) => !known.has(profile.id)).map((profile) => ({ ...profile, active: false })),
  ];
  if (JSON.stringify(next) === JSON.stringify(tables.profiles)) return false;
  tables.profiles = next;
  return true;
}

let running: Promise<void> | null = null;

async function refresh(): Promise<void> {
  const changes = await fetchChanges(searchFrom());
  const all: Changed[] = [...changes.customers, ...changes.properties, ...changes.credit, ...changes.registrations];
  const customers = fresh("customers", changes.customers, (row) => row.id);
  const properties = fresh("properties", changes.properties, (row) => row.id);
  const credit = fresh("credit", changes.credit, (row) => row.customer_id);
  const registrations = fresh("ie", changes.registrations, (row) => `${row.customer_id}:${row.registration}`);
  const tables = db.read();
  const teamChanged = applyTeam(tables, changes.team);
  const policyChanged = JSON.stringify(changes.policy) !== JSON.stringify(tables.credit_policy ?? null);
  if (customers.length || properties.length || credit.length || registrations.length || teamChanged || policyChanged) {
    db.apply((current) => {
      current.customers = upsert<Row<"customers">>(current.customers, customers, (row) => row.id);
      current.customer_properties = upsert<Row<"customer_properties">>(current.customer_properties, properties, (row) => row.id);
      current.customer_credit = upsert<Row<"customer_credit">>(current.customer_credit ?? [], credit, (row) => row.customer_id);
      current.credit_policy = changes.policy ?? undefined;
      current.erp.ie = upsert(current.erp.ie, registrations.map((row) => ({
        customerId: row.customer_id, ie: row.registration, status: row.status as IeStatus, checkedAt: row.checked_at, checkedBy: row.checked_by_name ?? undefined,
      })), (row) => `${row.customerId}:${row.ie}`);
    });
  }
  for (const { changed_at: changedAt } of all) {
    if (!newest || Date.parse(changedAt) > Date.parse(newest.changedAt)) newest = { changedAt, receivedAt: Date.now() };
  }
}

/** Busca o que mudou. Chamadas ao mesmo tempo esperam uma pela outra, para não perder a última gravação. */
export function refreshRegistrations(): Promise<void> {
  const next = (running ?? Promise.resolve()).catch(() => undefined).then(refresh);
  running = next;
  return next;
}

/** Depois de gravar. A gravação já valeu: se esta busca falhar, a próxima atualiza a tela. */
export const refreshAfterSave = () => refreshRegistrations().catch(() => undefined);

/** Põe na tela, na hora, o cliente que acabou de ser lido ou gravado. */
export function keepCustomer(customer: DbRow<"customers">) {
  if (!fresh("customers", [customer], (row) => row.id).length) return;
  db.apply((tables) => { tables.customers = upsert<Row<"customers">>(tables.customers, [customer], (row) => row.id); });
}

const REFRESH_MS = 60_000;

/** Enquanto o sistema está aberto: a cada minuto e ao voltar para a aba. Devolve como parar. */
export function watchRegistrations(): () => void {
  // Sem internet, a tela continua com o que já tinha e tenta de novo na próxima vez.
  const update = () => { if (document.visibilityState === "visible") refreshRegistrations().catch(() => undefined); };
  const timer = window.setInterval(update, REFRESH_MS);
  document.addEventListener("visibilitychange", update);
  return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", update); };
}

export function forgetRegistrations() {
  seen.clear();
  newest = null;
  running = null;
  db.forget();
}
