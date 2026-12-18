import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { installMemoryStorage } from "../demo/memoryStorage";
import type { SettlementInput } from "../../src/demo/erp/types";
import type { Row } from "../../src/demo/store/types";

beforeEach(() => { installMemoryStorage(); vi.resetModules(); vi.stubEnv("VITE_CLEAN_WORKSPACE", "1"); });
afterEach(() => vi.unstubAllEnvs());

const settle = (change: Partial<SettlementInput>): SettlementInput => ({ date: "2026-12-14", method: "Pix", interest: 0, fine: 0, discount: 0, note: "", ...change });

/** Uma venda de R$ 1.000 em 30/60 dias (vence 01/12 e 31/12) e um cliente sem venda. */
async function setup() {
  const { setToday } = await import("../../src/demo/store/ids");
  setToday(new Date(2026, 11, 14, 12));
  const { db } = await import("../../src/demo/store/db");
  const { setDemoRole } = await import("../../src/demo/app/session");
  setDemoRole("administrador");
  const customers = await import("../../src/demo/services/customerService");
  const erp = await import("../../src/demo/erp/service");
  const cash = await import("../../src/demo/erp/cash");
  const { customerPayments } = await import("../../src/demo/services/customerPaymentsService");
  const buyer = await customers.createCustomer({ legalName: "Comprador Exemplo" });
  const other = await customers.createCustomer({ legalName: "Outro Exemplo" });
  db.write((tables) => {
    tables.quotes.push({ id: "v1", quote_number: 77, status: "approved", customer_id: buyer.id, customer_name_snapshot: "Comprador Exemplo", grand_total: 1000, product_subtotal: 1000, payment_mode: null, approved_at: "2026-11-01T12:00:00.000Z", created_at: "2026-11-01T12:00:00.000Z" } as Row<"quotes">);
    tables.quote_items.push({ id: "v1-i", quote_id: "v1", display_order: 0, payment_term_snapshot: "30/60 dd" } as Row<"quote_items">);
  });
  return { db, erp, cash, buyer, history: () => customerPayments(db.read(), buyer.id), otherHistory: () => customerPayments(db.read(), other.id) };
}

test("mostra quando, como e onde pagou, com atraso, juros e quem recebeu", async () => {
  const { erp, cash, history, otherHistory } = await setup();
  expect(history()).toEqual({ payments: [], total: 0, late: 0, discounted: 0 });
  await erp.receiveTitle("v1:1", "sicoob", settle({ interest: 10, note: "Pago pelo filho" }));
  cash.openCashSession("daily", 0);
  await erp.receiveTitle("v1:2", "sicoob", settle({ method: "Dinheiro", cashAccount: "daily", discount: 20 }));
  const { payments, total, late } = history();
  expect([total, late]).toEqual([990, 1]);
  expect(payments.find((item) => item.key === "v1:1")).toMatchObject({ date: "2026-12-14", document: "#77 · 1/2", dueDate: "2026-12-01", daysLate: 13, received: 510, original: 500, method: "Pix", account: "Sicoob", note: "Pago pelo filho", clearing: null });
  expect(payments.find((item) => item.key === "v1:2")).toMatchObject({ daysLate: 0, received: 480, original: 500, method: "Dinheiro", account: "Caixa Diário" });
  expect(payments.every((item) => item.by)).toBe(true);
  expect(otherHistory().payments).toEqual([]);
});

test("cheque aparece a compensar até cair no banco", async () => {
  const { db, erp, cash, history } = await setup();
  cash.openCashSession("daily", 0);
  await erp.receiveTitle("v1:1", "sicoob", settle({ method: "Cheque", cashAccount: "daily", instrument: { reference: "CH-1", brand: "", due: "2026-12-14", fee: 0, installments: 1 } }));
  expect(history().payments[0]).toMatchObject({ method: "Cheque", clearing: { cleared: 0, total: 1 } });
  cash.clearPendingCash(db.read().erp.cash!.pending[0].id, "itau", 500, "2026-12-14");
  expect(history().payments[0].clearing).toEqual({ cleared: 1, total: 1 });
});

test("pagamento de venda cancelada continua no histórico", async () => {
  const { db, erp, history } = await setup();
  await erp.receiveTitle("v1:1", "itau", settle({ interest: 10 }));
  db.write((tables) => { tables.quotes.find((quote) => quote.id === "v1")!.status = "cancelled"; });
  expect(history().payments).toEqual([expect.objectContaining({ document: "#77 · parcela 1", received: 510, original: 500, saleCancelled: true, account: "Itaú" })]);
});

test("conta avulsa entra pelo nome só quando ele é de um cliente só", async () => {
  const { db, erp, history, buyer } = await setup();
  const extra = await erp.createReceivable({ customer: "comprador exemplo", description: "Sacaria", dueDate: "2026-12-14", amount: 80 });
  await erp.receiveTitle(`avulso:${extra.id}:1`, "sicoob", settle({}));
  expect(history().payments).toEqual([expect.objectContaining({ document: "Sacaria", received: 80 })]);
  db.write((tables) => { tables.customers.push({ ...tables.customers.find((item) => item.id === buyer.id)!, id: "homonimo" }); });
  expect(history().payments).toEqual([]);
});

test("boleto descontado e já vencido só é avisado: quem recebe é o banco", async () => {
  const { db, history } = await setup();
  db.write((tables) => { tables.erp.anticipations = [{ id: "a", bank: "itau", date: "2026-11-10", gross: 500, interest: 0, iof: 0, fees: 0, net: 500, titles: [{ key: "v1:1", quoteId: "v1", customer: "x", dueDate: "2026-12-01", amount: 500, days: 21, interest: 0, iof: 0, fee: 0, net: 500 }] }]; });
  expect(history()).toMatchObject({ payments: [], discounted: 1 });
});
