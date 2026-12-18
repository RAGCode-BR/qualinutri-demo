import { beforeEach, expect, test, vi } from "vitest";
import { installMemoryStorage } from "../demo/memoryStorage";
import { giveActiveIe } from "../demo/activeIe";
import { saleIdentityProblem } from "../../src/domain/customers/saleIdentity";
import type { QuoteSnapshot } from "../../src/types/quote";

beforeEach(() => { installMemoryStorage(); vi.resetModules(); });

// Documentos fictícios: CPF e CNPJ de teste com dígitos válidos.
const CPF = "529.982.247-25";
const CNPJ = "11.222.333/0001-81";

test("pessoa física precisa de CPF válido e RG; pessoa jurídica não", () => {
  expect(saleIdentityProblem({ person_type: "fisica", document: CPF, rg: "1234567" })).toBeNull();
  expect(saleIdentityProblem({ person_type: "fisica", document: CPF, rg: " " })).toContain("sem RG");
  expect(saleIdentityProblem({ person_type: "fisica", document: "111.111.111-11", rg: "1234567" })).toContain("sem CPF válido");
  expect(saleIdentityProblem({ person_type: "fisica", document: CNPJ, rg: "1234567" })).toContain("sem CPF válido");
  expect(saleIdentityProblem({ person_type: "fisica", document: null, rg: null })).toBe("Cliente pessoa física sem CPF e RG no cadastro. Complete o cadastro para vender.");
  expect(saleIdentityProblem({ person_type: "juridica", document: null, rg: null })).toBeNull();
});

test("sem tipo de pessoa: CNPJ válido passa, o resto é cobrado como pessoa física", () => {
  expect(saleIdentityProblem({ person_type: null, document: CNPJ })).toBeNull();
  expect(saleIdentityProblem({ person_type: null, document: CPF, rg: "1234567" })).toBeNull();
  expect(saleIdentityProblem({ person_type: null, document: null, rg: null })).toContain("ou sem o tipo de pessoa");
  // Documento que veio do cadastro antigo sem passar na validação conta como informado, mas inválido.
  expect(saleIdentityProblem({ person_type: "fisica", document: null, rg: "1234567", legacy_details: { document_raw: "123" } })).toContain("sem CPF válido");
});

test("venda sem RG é barrada até para o administrador; o rascunho é aceito", async () => {
  const { db } = await import("../../src/demo/store/db");
  const customers = await import("../../src/demo/services/customerService");
  const quotes = await import("../../src/demo/services/quoteService");
  const { setDemoRole } = await import("../../src/demo/app/session");
  setDemoRole("administrador");
  const customer = await customers.createCustomer({ legalName: "Produtor Teste" });
  db.write((tables) => { giveActiveIe(tables, customer.id); tables.customers.find((item) => item.id === customer.id)!.rg = null; });
  const item = db.read().quote_items[0];
  const sale = (status: "approved" | "draft" = "approved"): QuoteSnapshot => ({
    status, calculationVersion: "teste", customerId: customer.id, customerName: "Produtor Teste", customerDocument: null,
    priceTableId: null, discountTableId: null, freightTableId: null, handlingRateTableId: null, policyVersionId: null,
    anticipatedPayment: false, anticipatedDiscountPercentage: 0, freightTableName: null, freightZone: null, loadType: null, handlingRatePerTon: 0,
    productSubtotal: 1000, freightTotal: 0, handlingTotal: 0, economyTotal: 0, grandTotal: 1000, notes: null, paymentMode: null, deliveryPlace: null,
    items: [{ displayOrder: 0, productId: item.product_id, paymentTermId: null, discountRuleId: null, productName: "Produto X", categoryName: "Rações", weightKg: 40, paymentTerm: "À vista", tableUnitPrice: 100, quantity: 10, lineDiscountPercentage: 0, anticipatedDiscountPercentage: 0, totalDiscountPercentage: 0, finalUnitPrice: 100, economyPerUnit: 0, freightPerUnit: 0, handlingPerUnit: 0, productSubtotal: 1000, freightSubtotal: 0, handlingSubtotal: 0, total: 1000 }],
  });

  const before = db.read().quotes.length;
  await expect(quotes.createQuote(sale())).rejects.toThrow("sem RG");
  expect(db.read().quotes).toHaveLength(before);
  const draft = await quotes.createQuote(sale("draft"));
  await expect(quotes.advanceQuoteStatus(draft.id, "approved")).rejects.toThrow("sem RG");

  db.write((tables) => { tables.customers.find((entry) => entry.id === customer.id)!.rg = "7654321"; });
  await quotes.advanceQuoteStatus(draft.id, "approved");
  expect(db.read().quotes.find((quote) => quote.id === draft.id)!.status).toBe("approved");
});

test("os clientes de exemplo pessoa física já têm CPF e RG", async () => {
  const { buildSeed } = await import("../../src/demo/seed");
  const people = buildSeed(new Date("2026-12-18T12:00:00")).customers;
  expect(people.every((customer) => saleIdentityProblem(customer) === null)).toBe(true);
});
