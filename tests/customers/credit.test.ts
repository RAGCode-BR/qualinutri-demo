import { giveActiveIe } from "../demo/activeIe";
import { beforeEach, expect, test, vi } from "vitest";
import { creditBlocks, creditProblems, creditTerms, currentConcept, emptyCredit, nextReview, toCredit, type CustomerCredit } from "../../src/domain/customers/credit";
import type { Row } from "../../src/demo/store/types";
import type { QuoteSnapshot } from "../../src/types/quote";
import { installMemoryStorage } from "../demo/memoryStorage";

const DAY = "2026-12-14";
const clear = { openAmount: 0, lateAmount: 0, lateTitles: 0, maxLate: 0 };
const late = { openAmount: 900, lateAmount: 400, lateTitles: 1, maxLate: 3 };
const credit = (change: Partial<CustomerCredit>): CustomerCredit => ({ ...emptyCredit, ...change });
const fields = (change: Partial<CustomerCredit>, previous: CustomerCredit | null = null) => creditProblems(credit(change), previous, DAY).map((item) => item.field);
const term = { cash: false, total: 500 };

beforeEach(() => { installMemoryStorage(); vi.resetModules(); });

test("nada é obrigatório, mas o preenchido é conferido", () => {
  expect(fields({})).toEqual([]);
  expect(fields({ limit: "abc", reviewed_on: "2026-12-15", block_days: "x", land_value: "z" })).toEqual(["limit", "land_value", "reviewed_on", "block_days"]);
  expect(fields({ limit: "3.000,00", reviewed_on: DAY, block_days: "5" })).toEqual([]);
});

test("grava só o preenchido e volta igual para a tela", () => {
  expect(creditTerms(emptyCredit)).toEqual({});
  const value = credit({ limit: "3.000,50", concept: "bom", block_days: "5", cash_only: true });
  expect(creditTerms(value)).toEqual({ limit: 3000.5, concept: "bom", block_days: 5, cash_only: true });
  expect(toCredit(creditTerms(value))).toEqual(value);
  expect(toCredit(creditTerms(credit({ limit: "0" }))).limit).toBe("0,00");
});

test("campos que saíram da aba (risco, descontos, vencimento, observação) somem ao salvar de novo", () => {
  const stored = { limit: 2000, concept: "bom", risk: "alto", max_discount: 7.5, due_type: "dia", due_day: 10, protest: "sim", note: "texto antigo", payer_id: "x", no_collection: true };
  const value = toCredit(stored);
  expect(value).toEqual(credit({ limit: "2.000,00", concept: "bom" }));
  expect(creditTerms(value)).toEqual({ limit: 2000, concept: "bom" });
});

test("atraso bloqueia qualquer venda, respeitando a tolerância", () => {
  expect(creditBlocks(emptyCredit, clear, term)).toEqual([]);
  expect(creditBlocks(emptyCredit, late, { cash: true, total: 10 })).toEqual([expect.stringContaining("1 parcela em atraso, somando R$ 400,00 (a mais antiga há 3 dias)")]);
  expect(creditBlocks(credit({ block_days: "2" }), late, term)).toHaveLength(1);
  expect(creditBlocks(credit({ block_days: "3" }), late, term)).toEqual([]);
  expect(creditBlocks(credit({ skip_overdue: true }), late, term)).toEqual([]);
});

test("limite conta o que está em aberto e só vale para venda a prazo", () => {
  expect(creditBlocks(credit({ limit: "500" }), clear, term)).toEqual([]);
  expect(creditBlocks(credit({ limit: "1.000" }), { ...clear, openAmount: 600 }, term)).toEqual([expect.stringContaining("ultrapassado em R$ 100,00")]);
  expect(creditBlocks(credit({ limit: "1.000" }), { ...clear, openAmount: 600 }, { cash: true, total: 500 })).toEqual([]);
  expect(creditBlocks(credit({ limit: "0" }), clear, term)).toHaveLength(1);
});

test("só à vista, bloqueado e venda sempre liberada", () => {
  expect(creditBlocks(credit({ cash_only: true }), clear, term)).toHaveLength(1);
  expect(creditBlocks(credit({ concept: "avista" }), clear, term)).toHaveLength(1);
  expect(creditBlocks(credit({ concept: "avista", cash_only: true }), clear, { cash: true, total: 500 })).toEqual([]);
  expect(creditBlocks(credit({ concept: "bloqueado" }), clear, { cash: true, total: 1 })).toHaveLength(1);
  expect(creditBlocks(credit({ concept: "ruim" }), clear, { cash: true, total: 1 })).toEqual(["Cliente com conceito “Ruim”."]);
  expect(creditBlocks(credit({ concept: "atraso" }), clear, term)).toEqual([]);
  expect(creditBlocks(credit({ concept: "bloqueado", cash_only: true, limit: "1", always_released: true }), late, term)).toEqual([]);
});

test("o conceito vira “Em atraso” sozinho e volta quando o cliente paga", () => {
  expect(currentConcept(credit({ concept: "bom" }), clear)).toBe("Bom");
  expect(currentConcept(credit({ concept: "bom" }), late)).toBe("Em atraso");
  expect(currentConcept(emptyCredit, clear)).toBeNull();
  expect(nextReview("2026-12-14")).toBe("2027-03-14");
});

const snapshot = (customerId: string, paymentTerm: string, productId: string | null): QuoteSnapshot => ({
  status: "approved", calculationVersion: "teste", customerId, customerName: "Cliente Crédito", customerDocument: null,
  priceTableId: null, discountTableId: null, freightTableId: null, handlingRateTableId: null, policyVersionId: null,
  anticipatedPayment: false, anticipatedDiscountPercentage: 0, freightTableName: null, freightZone: null, loadType: null, handlingRatePerTon: 0,
  productSubtotal: 1000, freightTotal: 0, handlingTotal: 0, economyTotal: 0, grandTotal: 1000, notes: null, paymentMode: null,
  items: [{ displayOrder: 0, productId: productId as string, paymentTermId: null, discountRuleId: null, productName: "Produto X", categoryName: "Rações", weightKg: 40, paymentTerm, tableUnitPrice: 100, quantity: 10, lineDiscountPercentage: 0, anticipatedDiscountPercentage: 0, totalDiscountPercentage: 0, finalUnitPrice: 100, economyPerUnit: 0, freightPerUnit: 0, handlingPerUnit: 0, productSubtotal: 1000, freightSubtotal: 0, handlingSubtotal: 0, total: 1000 }],
});

async function setup() {
  const { setToday } = await import("../../src/demo/store/ids");
  setToday(new Date(2026, 11, 14, 12));
  const { db } = await import("../../src/demo/store/db");
  const customers = await import("../../src/demo/services/customerService");
  const service = await import("../../src/demo/services/customerCreditService");
  const quotes = await import("../../src/demo/services/quoteService");
  const { setDemoRole } = await import("../../src/demo/app/session");
  const customer = await customers.createCustomer({ legalName: "Cliente Crédito" });
  db.write((tables) => giveActiveIe(tables, customer.id));
  const productId = db.read().quote_items[0].product_id;
  return { db, service, quotes, setDemoRole, id: customer.id, sale: (paymentTerm: string) => snapshot(customer.id, paymentTerm, productId) };
}

test("venda acima do limite é recusada sem mudar nada, e a liberação vale para uma só", async () => {
  const { db, service, quotes, setDemoRole, id, sale } = await setup();
  await service.saveCustomerCredit(id, credit({ limit: "1.500,00" }));
  await quotes.createQuote(sale("30 dd"));
  const before = { number: db.read().seq.quote, quotes: db.read().quotes.length };
  await expect(quotes.createQuote(sale("30 dd"))).rejects.toThrow("ultrapassado em R$ 500,00");
  expect({ number: db.read().seq.quote, quotes: db.read().quotes.length }).toEqual(before);
  await quotes.createQuote(sale("À vista"));

  // O rascunho é sempre aceito; a trava vale na confirmação.
  const draft = await quotes.createQuote({ ...sale("30 dd"), status: "draft" });
  await expect(quotes.advanceQuoteStatus(draft.id, "approved")).rejects.toThrow("Venda bloqueada");

  setDemoRole("comercial");
  await expect(service.releaseNextSale(id)).rejects.toThrow("não tem permissão");
  expect(() => service.readCustomerCredit(id)).toThrow("não tem permissão");
  await expect(service.saveCustomerCredit(id, emptyCredit)).rejects.toThrow("não tem permissão");
  setDemoRole("administrador");

  await service.releaseNextSale(id);
  expect(service.saleRelease(db.read(), id)).toMatchObject({ open: true, quoteNumber: null });
  await quotes.advanceQuoteStatus(draft.id, "approved");
  expect(service.saleRelease(db.read(), id)).toMatchObject({ open: false, quoteNumber: draft.quote_number });
  await expect(quotes.createQuote(sale("30 dd"))).rejects.toThrow("Venda bloqueada");
});

test("parcela vencida bloqueia até ter baixa, mesmo sem crédito definido", async () => {
  const { db, service, quotes, id, sale } = await setup();
  db.write((tables) => {
    tables.quotes.push({ id: "q-late", quote_number: 9001, status: "approved", customer_id: id, customer_name_snapshot: "Cliente Crédito", grand_total: 800, payment_mode: null, approved_at: "2026-11-01T12:00:00.000Z", created_at: "2026-11-01T12:00:00.000Z" } as Row<"quotes">);
    tables.quote_items.push({ id: "qi-late", quote_id: "q-late", display_order: 0, payment_term_snapshot: "30 dd" } as Row<"quote_items">);
  });
  await expect(quotes.createQuote(sale("À vista"))).rejects.toThrow("1 parcela em atraso");
  db.write((tables) => { (tables.erp.receipts ??= []).push({ key: "q-late:1", paidAt: "2026-12-14", bank: null, amount: 800, by: "Teste" }); });
  const position = service.customerPosition(db.read(), id);
  expect(position).toMatchObject({ lateTitles: 0, openAmount: 0, available: null, lastMovement: { date: "2026-12-14", document: "Recebimento #9001 · 1/1", amount: 800 } });
  await quotes.createQuote(sale("À vista"));
});

test("aba em branco não cria registro, e o cliente não avaliza a si mesmo", async () => {
  const { db, service, id } = await setup();
  await service.saveCustomerCredit(id, emptyCredit);
  expect(db.read().customer_credit ?? []).toHaveLength(0);
  await expect(service.saveCustomerCredit(id, credit({ guarantor_id: id }))).rejects.toThrow("avalista dele mesmo");
});
