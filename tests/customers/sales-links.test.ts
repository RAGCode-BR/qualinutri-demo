import { giveActiveIe } from "../demo/activeIe";
import { beforeEach, expect, test, vi } from "vitest";
import { emptySalesLinks, paymentText, salesLinkColumns, salesLinkProblems, toSalesLinks, type CustomerSalesLinks } from "../../src/domain/customers/salesLinks";
import type { QuoteSnapshot } from "../../src/types/quote";
import { installMemoryStorage } from "../demo/memoryStorage";

const links = (change: Partial<CustomerSalesLinks>): CustomerSalesLinks => ({ ...emptySalesLinks, ...change });

beforeEach(() => { installMemoryStorage(); vi.resetModules(); });

test("nada é obrigatório; o segundo vendedor depende do primeiro", () => {
  expect(salesLinkProblems(emptySalesLinks)).toEqual([]);
  expect(salesLinkProblems(links({ seller_id: "a", second_seller_id: "b" }))).toEqual([]);
  expect(salesLinkProblems(links({ second_seller_id: "b" }))[0].message).toContain("primeiro");
  expect(salesLinkProblems(links({ seller_id: "a", second_seller_id: "a" }))[0].message).toContain("diferente");
});

test("grava só o preenchido, e a forma só quando o prazo tem as duas", () => {
  expect(salesLinkColumns(emptySalesLinks)).toEqual({ seller_id: null, second_seller_id: null, sales_defaults: null });
  const value = links({ seller_id: "a", payment_term: "30/60/90 ou 60 dd", payment_mode: "single", collector: "sicoob", carrier: " Transportes Modelo " });
  const columns = salesLinkColumns(value);
  expect(columns.sales_defaults).toEqual({ payment_term: "30/60/90 ou 60 dd", payment_mode: "single", collector: "sicoob", carrier: "Transportes Modelo" });
  expect(toSalesLinks(columns)).toEqual({ ...value, carrier: "Transportes Modelo" });
  expect(salesLinkColumns(links({ payment_term: "30 dd", payment_mode: "single" })).sales_defaults).toEqual({ payment_term: "30 dd" });
  expect(paymentText(value)).toBe("Direto: pagamento único em 60 dias");
  expect(toSalesLinks({})).toEqual(emptySalesLinks);
});

test("a venda sai no nome do vendedor fixo e não muda quando o cliente troca de vendedor", async () => {
  const { db } = await import("../../src/demo/store/db");
  const customers = await import("../../src/demo/services/customerService");
  const quotes = await import("../../src/demo/services/quoteService");
  const { getDemoViewer } = await import("../../src/demo/app/session");
  const { loadSalesReport } = await import("../../src/demo/services/reportService");
  const { isoDate, today } = await import("../../src/demo/store/ids");
  const [first, second] = db.read().profiles.filter((user) => user.active && user.role === "comercial");
  const customer = await customers.createCustomer({ legalName: "Cliente Vendedor", salesLinks: links({ seller_id: first.id, second_seller_id: second.id }) });
  db.write((tables) => giveActiveIe(tables, customer.id));
  const item = db.read().quote_items[0];
  const snapshot: QuoteSnapshot = {
    status: "approved", calculationVersion: "teste", customerId: customer.id, customerName: "Cliente Vendedor", customerDocument: null,
    priceTableId: null, discountTableId: null, freightTableId: null, handlingRateTableId: null, policyVersionId: null,
    anticipatedPayment: false, anticipatedDiscountPercentage: 0, freightTableName: null, freightZone: null, loadType: null, handlingRatePerTon: 0,
    productSubtotal: 1000, freightTotal: 0, handlingTotal: 0, economyTotal: 0, grandTotal: 1000, notes: null, paymentMode: null,
    items: [{ displayOrder: 0, productId: item.product_id, paymentTermId: null, discountRuleId: null, productName: "Produto X", categoryName: "Rações", weightKg: 40, paymentTerm: "À vista", tableUnitPrice: 100, quantity: 10, lineDiscountPercentage: 0, anticipatedDiscountPercentage: 0, totalDiscountPercentage: 0, finalUnitPrice: 100, economyPerUnit: 0, freightPerUnit: 0, handlingPerUnit: 0, productSubtotal: 1000, freightSubtotal: 0, handlingSubtotal: 0, total: 1000 }],
  };
  const revenue = async () => { const day = isoDate(today()); return (await loadSalesReport({ from: day, to: day })).sellers?.find((row) => row.name === (first.displayName || first.login))?.revenue ?? 0; };
  const before = await revenue();
  const saved = await quotes.createQuote(snapshot);
  const row = () => db.read().quotes.find((quote) => quote.id === saved.id)!;
  expect(row()).toMatchObject({ seller_id: first.id, second_seller_id: second.id, created_by: getDemoViewer().id });
  expect(await quotes.getQuoteSellerName(saved.id)).toBe(first.displayName || first.login);
  expect(await revenue()).toBe(before + 1000);

  const draft = await quotes.createQuote({ ...snapshot, status: "draft" });
  await customers.updateCustomer(customer.id, { legalName: "Cliente Vendedor", salesLinks: links({ seller_id: second.id }) }, customer);
  await quotes.updateQuote(draft.id, { ...snapshot, status: "draft" });
  expect(db.read().quotes.find((quote) => quote.id === draft.id)).toMatchObject({ seller_id: first.id });
  // Vendedor desativado: a venda volta a ser de quem a fez.
  db.write((tables) => { tables.profiles.find((user) => user.id === second.id)!.active = false; });
  const other = await quotes.createQuote({ ...snapshot, status: "draft" });
  expect(db.read().quotes.find((quote) => quote.id === other.id)).toMatchObject({ seller_id: null, second_seller_id: null });
});

test("só o administrador troca o vendedor; o resto da aba continua livre", async () => {
  const { db } = await import("../../src/demo/store/db");
  const customers = await import("../../src/demo/services/customerService");
  const { setDemoRole } = await import("../../src/demo/app/session");
  const seller = db.read().profiles.find((user) => user.role === "comercial")!;
  const customer = await customers.createCustomer({ legalName: "Cliente Fixo", salesLinks: links({ seller_id: seller.id }) });
  setDemoRole("comercial");
  await expect(customers.updateCustomer(customer.id, { legalName: "Cliente Fixo", salesLinks: emptySalesLinks }, customer)).rejects.toThrow("Somente administradores");
  await expect(customers.createCustomer({ legalName: "Cliente Novo", salesLinks: links({ seller_id: seller.id }) })).rejects.toThrow("Somente administradores");
  const updated = await customers.updateCustomer(customer.id, { legalName: "Cliente Fixo", salesLinks: links({ seller_id: seller.id, carrier: "Transportes Modelo" }) }, customer);
  expect(toSalesLinks(updated)).toMatchObject({ seller_id: seller.id, carrier: "Transportes Modelo" });
  await customers.createCustomer({ legalName: "Cliente Sem Vendedor", salesLinks: emptySalesLinks });
  setDemoRole("administrador");
});

test("sugere o que já foi usado em outros clientes", async () => {
  const customers = await import("../../src/demo/services/customerService");
  await customers.createCustomer({ legalName: "Cliente Pasta", salesLinks: links({ visit_folder: "Rota Norte", carrier: "Transportes Modelo" }) });
  const { links: known } = await customers.listCustomerSuggestions();
  expect(known.visit_folder).toContain("Rota Norte");
  expect(known.carrier).toContain("Transportes Modelo");
});
