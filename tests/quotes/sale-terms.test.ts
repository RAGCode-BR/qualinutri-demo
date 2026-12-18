import { beforeEach, expect, test, vi } from "vitest";
import { calculateCurrentOrder } from "../../src/domain";
import { initialSaleTerms, readSaleTerms, saleTermsColumns, saleTermsProblem, saleTermsText, toSaleTerms, type SaleTermsForm } from "../../src/domain/quotes/saleTerms";
import type { QuoteSnapshot } from "../../src/types/quote";
import { installMemoryStorage } from "../demo/memoryStorage";

beforeEach(() => { installMemoryStorage(); vi.resetModules(); });
const terms = (change: Partial<SaleTermsForm> = {}) => toSaleTerms({ ...initialSaleTerms, ...change });

test("transportadora precisa de nome e despesa precisa de valor e descrição", () => {
  expect(saleTermsProblem(terms())).toBeNull();
  expect(saleTermsProblem(terms({ freightPayer: "transportadora" }))?.field).toBe("carrier");
  expect(saleTermsProblem(terms({ freightPayer: "terceiro" }))).toBeNull();
  expect(saleTermsProblem(terms({ expense: "50" }))?.field).toBe("expenseDescription");
  expect(saleTermsProblem(terms({ expenseDescription: "Paletes" }))?.field).toBe("expense");
  expect(saleTermsProblem(terms({ expense: "-5", expenseDescription: "Paletes" }))?.field).toBe("expense");
  // A transportadora só é gravada quando é ela (ou um terceiro) quem leva.
  expect(terms({ carrier: "Cargas Exemplo" }).carrier).toBeNull();
});

test("a despesa soma no total sem mexer nos itens", () => {
  const item = { name: "Ração", tableUnitPrice: 100, quantity: 10, weightKg: 40, lineDiscountPercentage: 10 };
  const options = { anticipatedPayment: false, freight: { table: "none" as const }, handlingEnabled: false, handlingRatePerTon: 0, expense: 35.5 };
  const order = calculateCurrentOrder([item], options);
  expect(order).toMatchObject({ productSubtotal: 900, expenseTotal: 35.5, grandTotal: 935.5 });
  expect(order.items[0].finalUnitPrice).toBe(90);
  expect(calculateCurrentOrder([], options).grandTotal).toBe(0);
});

test("grava, reabre, duplica e mostra nos documentos; venda antiga não mostra nada", async () => {
  const { db } = await import("../../src/demo/store/db");
  const quotes = await import("../../src/demo/services/quoteService");
  const { setDemoRole } = await import("../../src/demo/app/session");
  setDemoRole("administrador");
  const form: SaleTermsForm = { saleType: "pedido", freightPayer: "transportadora", carrier: "Cargas Exemplo", expense: "50", expenseDescription: "Paletes" };
  const item = db.read().quote_items[0];
  const sale: QuoteSnapshot = {
    status: "draft", calculationVersion: "teste", customerId: null, customerName: null, customerDocument: null,
    priceTableId: null, discountTableId: null, freightTableId: null, handlingRateTableId: null, policyVersionId: null,
    anticipatedPayment: false, anticipatedDiscountPercentage: 0, freightTableName: null, freightZone: null, loadType: null, handlingRatePerTon: 0,
    productSubtotal: 1000, freightTotal: 0, handlingTotal: 0, economyTotal: 0, grandTotal: 1050, notes: null, paymentMode: null, terms: toSaleTerms(form),
    items: [{ displayOrder: 0, productId: item.product_id, paymentTermId: null, discountRuleId: null, productName: "Produto X", categoryName: "Rações", weightKg: 40, paymentTerm: "À vista", tableUnitPrice: 100, quantity: 10, lineDiscountPercentage: 0, anticipatedDiscountPercentage: 0, totalDiscountPercentage: 0, finalUnitPrice: 100, economyPerUnit: 0, freightPerUnit: 0, handlingPerUnit: 0, productSubtotal: 1000, freightSubtotal: 0, handlingSubtotal: 0, total: 1000 }],
  };
  await expect(quotes.createQuote({ ...sale, grandTotal: 1000 })).rejects.toThrow("totais da venda não conferem");
  await expect(quotes.createQuote({ ...sale, terms: toSaleTerms({ ...form, carrier: "" }) })).rejects.toThrow("transportadora");

  const { quote } = await quotes.getQuote((await quotes.createQuote(sale)).id);
  expect(quote).toMatchObject({ sale_type: "pedido", freight_payer: "transportadora", carrier_name: "Cargas Exemplo", expense_total: 50, expense_description: "Paletes", grand_total: 1050 });
  expect(readSaleTerms(quote)).toEqual(form);
  expect(saleTermsText(quote)).toEqual({ saleType: "Venda pedido", freightPayer: "Transportadora: Cargas Exemplo", expense: 50, expenseLabel: "Despesa: Paletes" });
  const copy = await quotes.getQuote((await quotes.duplicateQuote(quote.id)).id);
  expect(copy.quote).toMatchObject(saleTermsColumns(toSaleTerms(form)));

  expect(saleTermsText({})).toMatchObject({ saleType: null, freightPayer: null, expense: 0 });
  expect(readSaleTerms({})).toEqual(initialSaleTerms);
});
