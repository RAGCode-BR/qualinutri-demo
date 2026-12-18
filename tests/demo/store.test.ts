import { beforeEach, expect, test, vi } from "vitest";
import { installMemoryStorage } from "./memoryStorage";

async function loadDb() {
  vi.resetModules();
  return (await import("../../src/demo/store/db")).db;
}

beforeEach(() => { installMemoryStorage(); });

test("inicia com seed quando vazio", async () => {
  const db = await loadDb();
  expect(db.read().customers.length).toBeGreaterThan(0);
});

test("persiste write", async () => {
  const db = await loadDb();
  db.write((t) => { t.seq.quote = 999; });
  const again = await loadDb();
  expect(again.read().seq.quote).toBe(999);
});

test("resemeia quando a versão difere ou o JSON é inválido", async () => {
  const { STORAGE_KEY } = await import("../../src/demo/store/db");
  localStorage.setItem(STORAGE_KEY, "{");
  expect((await loadDb()).read().customers.length).toBeGreaterThan(0);
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 0, tables: {} }));
  expect((await loadDb()).read().customers.length).toBeGreaterThan(0);
});

test("funciona sem localStorage", async () => {
  installMemoryStorage({ broken: true });
  const db = await loadDb();
  expect(() => db.write((t) => { t.seq.quote = 5; })).not.toThrow();
  expect(db.read().seq.quote).toBe(5);
});

test("reset volta ao seed", async () => {
  const db = await loadDb();
  const count = db.read().customers.length;
  db.write((t) => { t.customers.pop(); });
  expect(db.read().customers.length).toBe(count - 1);
  db.reset();
  expect(db.read().customers.length).toBe(count);
});

test("subscribe é avisado a cada write", async () => {
  const db = await loadDb();
  const spy = vi.fn();
  const off = db.subscribe(spy);
  db.write(() => {});
  off();
  db.write(() => {});
  expect(spy).toHaveBeenCalledTimes(1);
});

test("retira os pedidos de exemplo de desconto e crédito também dos dados já gravados e mantém os demais", async () => {
  const db = await loadDb();
  const titles = db.read().erp.approvals.map((item) => item.title);
  const retired = ["Desconto de R$ 1,00 para arredondar o pedido #1131", "Liberar crédito acima do limite: Fazenda Santa Luzia"];
  expect(titles.filter((title) => retired.includes(title))).toEqual([]);
  expect(titles).toHaveLength(3);
  const kept = "Revisar crédito: Cliente Exemplo";
  db.write((t) => { for (const title of [...retired, kept]) t.erp.approvals.unshift({ ...t.erp.approvals[0], id: title, kind: "credito", title }); });
  expect((await loadDb()).read().erp.approvals.map((item) => item.title)).toEqual([kept, ...titles]);
});

test("locais de entrega já gravados passam a valer como propriedade nas visitas", async () => {
  const db = await loadDb();
  const customerId = db.read().customers[0].id;
  db.write((t) => { t.customers[0].delivery_addresses = [{ id: "entrega-antiga", name: "Sítio Antigo", city: "Juara", state: "MT" }]; });
  const rows = (await loadDb()).read().customer_properties.filter((item) => item.delivery_address_id === "entrega-antiga");
  expect(rows).toMatchObject([{ customer_id: customerId, name: "Sítio Antigo", city: "Juara", state: "MT", active: true }]);
});
