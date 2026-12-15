import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { installMemoryStorage } from "./memoryStorage";
import type { DemoTables, Row } from "../../src/demo/store/types";

const today = new Date(2026, 11, 14, 12);
const KEY = "qualinutri-demo:v1";

beforeEach(() => { installMemoryStorage(); vi.resetModules(); });
afterEach(() => vi.unstubAllEnvs());

/** Venda confirmada em 01/11/2026 com prazo 30/60: a primeira parcela já venceu. */
function addSale(tables: DemoTables, id: string, customerId = "c1") {
  tables.quotes.push({ id, quote_number: 5000 + tables.quotes.length, status: "approved", customer_id: customerId, customer_name_snapshot: "Cliente real", grand_total: 1000, product_subtotal: 1000, payment_mode: null, approved_at: "2026-11-01T12:00:00.000Z", created_at: "2026-11-01T12:00:00.000Z" } as Row<"quotes">);
  tables.quote_items.push({ id: `${id}-i`, quote_id: id, display_order: 0, payment_term_snapshot: "30/60 dd" } as Row<"quote_items">);
}

test("venda real vencida fica em atraso até ter baixa, em todas as vendas", async () => {
  const { buildSeed } = await import("../../src/demo/seed");
  const { isLate, receivables } = await import("../../src/demo/kpis/finance");
  const { customerScore } = await import("../../src/demo/erp/finance");
  const { demoAlerts } = await import("../../src/demo/kpis/alerts");
  const tables = buildSeed(today);
  for (let index = 0; index < 40; index += 1) addSale(tables, `real-${index}`);
  const mine = receivables(tables, today).filter((item) => item.quoteId.startsWith("real-"));
  expect(mine).toHaveLength(80);
  expect(mine.filter((item) => isLate(item, "2026-12-14"))).toHaveLength(40);
  expect(mine.every((item) => item.paidAt === null)).toBe(true);
  expect(customerScore(tables, "c1", today)).toMatchObject({ lateTitles: 40, lateAmount: 20_000, openAmount: 40_000, level: "vermelho" });
  expect(demoAlerts(tables, today).filter((alert) => alert.id.startsWith("r-real-"))).toHaveLength(40);
});

test("as vendas fictícias continuam simulando pagamento, com poucas em atraso", async () => {
  const { buildSeed } = await import("../../src/demo/seed");
  const { receivables } = await import("../../src/demo/kpis/finance");
  const due = receivables(buildSeed(today), today).filter((item) => item.dueDate < "2026-12-14");
  const open = due.filter((item) => !item.paidAt);
  expect(due.length).toBeGreaterThan(50);
  expect(open.length).toBeGreaterThan(0);
  expect(open.length / due.length).toBeLessThan(0.2);
});

test("título já descontado no banco não vira atraso do cliente ao vencer", async () => {
  const { emptyWorkspace } = await import("../../src/demo/store/empty");
  const { isLate, isSettled, receivables } = await import("../../src/demo/kpis/finance");
  const tables = emptyWorkspace();
  addSale(tables, "real-1");
  tables.erp.anticipations = [{ id: "a", bank: "itau", date: "2026-11-10", gross: 500, interest: 0, iof: 0, fees: 0, net: 500, titles: [{ key: "real-1:1", quoteId: "real-1", customer: "Cliente real", dueDate: "2026-12-01", amount: 500, days: 21, interest: 0, iof: 0, fee: 0, net: 500 }] }];
  const [first, second] = receivables(tables, today);
  expect([isLate(first, "2026-12-14"), isSettled(first, "2026-12-14")]).toEqual([false, true]);
  expect([isLate(second, "2026-12-14"), isSettled(second, "2026-12-14")]).toEqual([false, false]);
});

test("dados da demonstração gravados antes da correção: só as vendas do seed seguem simuladas", async () => {
  const { buildSeed } = await import("../../src/demo/seed");
  const old = buildSeed(today);
  const seeded = old.erp.simulatedSales!;
  delete old.erp.simulatedSales;
  addSale(old, "real-1");
  localStorage.setItem(KEY, JSON.stringify({ version: 6, seededOn: "2026-12-14", tables: old }));
  const { db } = await import("../../src/demo/store/db");
  expect(db.read().erp.simulatedSales).toEqual(seeded);
  expect(db.read().erp.simulatedSales).not.toContain("real-1");
});

test("sistema publicado já em uso: mantém as vendas, ganha as contas e aceita a baixa", async () => {
  vi.stubEnv("VITE_CLEAN_WORKSPACE", "1");
  const { emptyWorkspace } = await import("../../src/demo/store/empty");
  const { setToday } = await import("../../src/demo/store/ids");
  setToday(today);
  const old = emptyWorkspace();
  old.erp.banks = [];
  addSale(old, "real-1");
  localStorage.setItem(KEY, JSON.stringify({ version: 6, cleaned: true, seededOn: "2026-12-14", tables: old }));
  const { db } = await import("../../src/demo/store/db");
  const { anticipate, receiveTitle } = await import("../../src/demo/erp/service");
  const { receivables } = await import("../../src/demo/kpis/finance");
  expect(db.read().quotes).toHaveLength(1);
  expect(db.read().erp.banks.map((bank) => [bank.id, bank.balance])).toEqual([["sicoob", 0], ["itau", 0]]);
  expect(receivables(db.read(), today)[0].paidAt).toBeNull();
  await receiveTitle("real-1:1", "sicoob", { method: "Pix", date: "2026-12-14", interest: 0, fine: 0, discount: 0, note: "" });
  expect(receivables(db.read(), today)[0].paidAt).toBe("2026-12-14");
  expect(db.read().erp.banks[0].balance).toBe(500);
  await expect(anticipate(["real-1:2"], "sicoob")).rejects.toThrow("taxa de desconto");
});
