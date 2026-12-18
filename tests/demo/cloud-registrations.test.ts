import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { installMemoryStorage } from "./memoryStorage";

const OLD = "qualinutri-demo:v1", CLOUD = "qualinutri-cloud:v1";
const admin = { id: "u-1", login: "chefe", displayName: "Chefe", role: "administrador" as const, active: true, mustChangePassword: false };
const seller = { ...admin, id: "u-2", role: "comercial" as const };

let rows: Record<string, unknown[]>;
/** Cliente mínimo do Supabase: responde às consultas com as linhas do teste. */
const fake = {
  from: (table: string) => {
    const query = {
      select: () => query, gt: () => query, order: () => query,
      range: () => Promise.resolve({ data: rows[table] ?? [], error: null }),
      maybeSingle: () => Promise.resolve({ data: null, error: null }),
    };
    return query;
  },
  rpc: (name: string) => Object.assign(Promise.resolve({ data: rows[name] ?? [], error: null }), { range: () => Promise.resolve({ data: rows[name] ?? [], error: null }) }),
};

beforeEach(() => {
  installMemoryStorage();
  vi.resetModules();
  vi.stubEnv("VITE_CLOUD_WORKSPACE", "1");
  vi.doMock("../../src/lib/supabase", () => ({ supabase: fake, isSupabaseConfigured: true }));
  rows = {};
});
afterEach(() => { vi.unstubAllEnvs(); vi.doUnmock("../../src/lib/supabase"); });

async function device(cleaned = true) {
  const { emptyWorkspace } = await import("../../src/demo/store/empty");
  const { emptyCustomerBlocks } = await import("../../src/demo/registrations/customer");
  const { identificationColumns, toIdentification } = await import("../../src/domain/customers/identification");
  const tables = emptyWorkspace();
  const at = "2026-12-01T12:00:00.000Z";
  const customer = (id: string, change = {}) => ({
    ...identificationColumns(toIdentification(undefined, "2026-12-01")), ...emptyCustomerBlocks, registered_on: "2026-12-01", id, code: "C00001", legal_name: `Cliente ${id}`,
    trade_name: null, document: null, phone: null, email: null, notes: null, legacy_code: null, legacy_details: null, created_at: at, updated_at: at, created_by: null, updated_by: null, ...change,
  });
  tables.customers.push(customer("tga:1:F1"), customer("tga:1:F2", { updated_at: "2026-12-02T12:00:00.000Z" }), customer("local-1"));
  tables.customer_credit = [{ customer_id: "local-1", terms: { limit: 100 } }] as never;
  tables.quotes.push({ id: "q1", customer_id: "tga:1:F1", notes: "venda do F1" } as never);
  const raw = JSON.stringify({ version: 6, cleaned, seededOn: "2026-12-01", tables });
  localStorage.setItem(OLD, raw);
  return raw;
}

const enter = async (viewer: typeof admin | typeof seller) => (await import("../../src/demo/app/session")).setCloudViewer(viewer);

test("ninguém é administrador antes de entrar", async () => {
  const { getDemoViewer } = await import("../../src/demo/app/session");
  expect(getDemoViewer()).toMatchObject({ role: "consulta", active: false });
});

test("a cópia de trabalho liga as vendas ao cliente do banco e não altera os dados do aparelho", async () => {
  const raw = await device();
  const { db, prepareCloudWorkspace } = await import("../../src/demo/store/db");
  prepareCloudWorkspace(new Map([["tga:1:F1", "uuid-f1"]]));
  expect(db.read().quotes[0].customer_id).toBe("uuid-f1");
  expect(db.read().customers).toEqual([]);
  expect(db.read().profiles.every((profile) => !profile.active)).toBe(true);
  expect(localStorage.getItem(OLD)).toBe(raw);
});

test("gravar outras áreas não deixa clientes do banco neste aparelho", async () => {
  await device();
  const { db } = await import("../../src/demo/store/db");
  db.apply((tables) => { tables.customers.push({ id: "uuid-1", legal_name: "Cliente do banco" } as never); });
  db.write((tables) => { tables.seq.quote = 7; });
  expect(db.read().customers).toHaveLength(1);
  expect(localStorage.getItem(CLOUD)).not.toContain("Cliente do banco");
  expect(JSON.parse(localStorage.getItem(CLOUD)!).tables.seq.quote).toBe(7);
});

test("cliente importado só conta como editado quando alguém o alterou", async () => {
  await device();
  await enter(admin);
  const data = await (await import("../../src/demo/cloud/upload")).findDeviceData();
  expect(data?.customers.map(({ source_id, edited }) => [source_id, edited])).toEqual([["tga:1:F1", false], ["tga:1:F2", true], ["local-1", true]]);
  expect(data?.credit).toHaveLength(1);
});

test("clientes de exemplo da demonstração não são enviados; os cadastrados à mão, sim", async () => {
  await device(false);
  const { buildSeed } = await import("../../src/demo/seed");
  const stored = JSON.parse(localStorage.getItem(OLD)!);
  const examples = buildSeed(new Date("2026-03-01T12:00:00")).customers;
  stored.tables.customers.push(...examples);
  localStorage.setItem(OLD, JSON.stringify(stored));
  await enter(admin);
  const data = await (await import("../../src/demo/cloud/upload")).findDeviceData();
  expect(examples.length).toBeGreaterThan(0);
  expect(data?.customers.map((item) => item.source_id)).toEqual(["tga:1:F1", "tga:1:F2", "local-1"]);
});

test("já enviado não repete; o crédito espera um administrador", async () => {
  await device();
  await enter(seller);
  const { findDeviceData } = await import("../../src/demo/cloud/upload");
  const data = await findDeviceData();
  localStorage.setItem("qualinutri-cloud:sent", JSON.stringify({ fingerprint: data!.fingerprint, credit: false }));
  expect(await findDeviceData()).toBeNull();
  await enter(admin);
  expect(await findDeviceData()).not.toBeNull();
  localStorage.setItem("qualinutri-cloud:sent", JSON.stringify({ fingerprint: data!.fingerprint, credit: true }));
  expect(await findDeviceData()).toBeNull();
});

test("aparelho novo não tem nada para enviar", async () => {
  await enter(admin);
  expect(await (await import("../../src/demo/cloud/upload")).findDeviceData()).toBeNull();
});

test("busca do banco atualiza a tela uma vez só por novidade", async () => {
  const { db } = await import("../../src/demo/store/db");
  const { refreshRegistrations } = await import("../../src/demo/cloud/registrations");
  rows = {
    customers: [{ id: "c1", legal_name: "Um", changed_at: "2026-12-16T10:00:00+00:00" }],
    customer_state_registrations: [{ customer_id: "c1", registration: "131112223", status: "ativa", checked_at: "2026-12-16T10:00:00+00:00", checked_by: null, checked_by_name: "Chefe", changed_at: "2026-12-16T10:00:00+00:00" }],
    list_team: [{ id: "u-1", name: "Chefe", role: "administrador", active: true }],
  };
  db.read();
  let updates = 0;
  db.subscribe(() => { updates += 1; });
  await refreshRegistrations();
  await refreshRegistrations();
  expect(updates).toBe(1);
  expect(db.read().erp.ie).toEqual([{ customerId: "c1", ie: "131112223", status: "ativa", checkedAt: "2026-12-16T10:00:00+00:00", checkedBy: "Chefe" }]);
  expect(db.read().profiles.find((profile) => profile.id === "u-1")).toMatchObject({ displayName: "Chefe", active: true });
  rows.customers = [{ id: "c1", legal_name: "Um editado", changed_at: "2026-12-16T10:05:00+00:00" }];
  await refreshRegistrations();
  expect(updates).toBe(2);
  expect(db.read().customers.map((customer) => customer.legal_name)).toEqual(["Um editado"]);
});
