import { giveActiveIe } from "./activeIe";
import { beforeEach, expect, test, vi } from "vitest";
import { installMemoryStorage } from "./memoryStorage";
import type { QuoteSnapshot } from "../../src/types/quote";

beforeEach(() => { installMemoryStorage(); vi.resetModules(); });

/** Venda de 10 sacas do produto prd-01 (à vista 118,90 na demonstração). */
function sale(options: { price?: number; percent?: number; anticipated?: boolean; authorization?: string | null } = {}): QuoteSnapshot {
  const price = options.price ?? 118.9;
  const percent = options.percent ?? 0;
  const anticipated = options.anticipated ? 1.5 : 0;
  const total = percent + anticipated;
  const final = price * (1 - total / 100);
  const subtotal = final * 10;
  return {
    status: "draft", calculationVersion: "teste", customerId: null, customerName: null, customerDocument: null,
    priceTableId: null, discountTableId: null, freightTableId: null, handlingRateTableId: null, policyVersionId: null,
    anticipatedPayment: Boolean(options.anticipated), anticipatedDiscountPercentage: anticipated, freightTableName: null, freightZone: null, loadType: null, handlingRatePerTon: 0,
    productSubtotal: subtotal, freightTotal: 0, handlingTotal: 0, economyTotal: (price - final) * 10, grandTotal: subtotal, notes: null, paymentMode: null,
    saleDiscount: percent > 0 ? { mode: "percent", value: percent, lineName: null } : null,
    discountAuthorizationId: options.authorization ?? null,
    items: [{ displayOrder: 0, productId: "prd-01", paymentTermId: "term-cash", discountRuleId: null, productName: "Ração Inicial Bezerros 22%", categoryName: "Rações", weightKg: 40, paymentTerm: "À vista", tableUnitPrice: price, quantity: 10, lineDiscountPercentage: percent, anticipatedDiscountPercentage: anticipated, totalDiscountPercentage: total, finalUnitPrice: final, economyPerUnit: price - final, freightPerUnit: 0, handlingPerUnit: 0, productSubtotal: subtotal, freightSubtotal: 0, handlingSubtotal: 0, total: subtotal }],
  };
}

const termsOf = (snapshot: QuoteSnapshot) => ({
  productSubtotal: Math.round(snapshot.productSubtotal * 100) / 100,
  concession: Math.round((118.9 * 10 - snapshot.productSubtotal) * 100) / 100,
  anticipated: snapshot.anticipatedPayment,
});

async function setup() {
  const quotes = await import("../../src/demo/services/quoteService");
  const release = await import("../../src/demo/services/releasePasswordService");
  const { setDemoRole } = await import("../../src/demo/app/session");
  const { db } = await import("../../src/demo/store/db");
  return { quotes, release, setDemoRole, db };
}

test("vendedor salva sem desconto; com desconto, antecipado ou preço abaixo da tabela, só com liberação", async () => {
  const { quotes, setDemoRole } = await setup();
  setDemoRole("comercial");
  await expect(quotes.createQuote(sale())).resolves.toBeTruthy();
  await expect(quotes.createQuote(sale({ percent: 3 }))).rejects.toThrow("Peça a senha de um administrador");
  await expect(quotes.createQuote(sale({ anticipated: true }))).rejects.toThrow("Peça a senha de um administrador");
  await expect(quotes.createQuote(sale({ price: 110 }))).rejects.toThrow("Peça a senha de um administrador");
  // Administrador logado dispensa a senha.
  setDemoRole("administrador");
  await expect(quotes.createQuote(sale({ percent: 3 }))).resolves.toBeTruthy();
});

test("senha errada é recusada e trava depois de 5 erros; a certa libera uma venda só", async () => {
  const { quotes, release, setDemoRole, db } = await setup();
  setDemoRole("comercial");
  const discounted = sale({ percent: 5 });
  const terms = termsOf(discounted);
  await expect(release.authorizeDiscount({ adminId: "demo-admin", password: "0000", terms })).rejects.toThrow("Senha incorreta. Restam 4 tentativas.");
  // Só administrador ativo libera.
  await expect(release.authorizeDiscount({ adminId: "demo-seller-1", password: release.DEMO_RELEASE_PASSWORD, terms })).rejects.toThrow("Senha incorreta");

  const auth = await release.authorizeDiscount({ adminId: "demo-admin", password: release.DEMO_RELEASE_PASSWORD, terms });
  expect(auth).toMatchObject({ adminName: "Usuário Demonstração", quoteId: null });
  const saved = await quotes.createQuote({ ...discounted, discountAuthorizationId: auth.id });
  expect(db.read().quotes.find((quote) => quote.id === saved.id)?.discount_authorization_id).toBe(auth.id);
  // Já usada: não serve para outra venda.
  await expect(quotes.createQuote({ ...discounted, discountAuthorizationId: auth.id })).rejects.toThrow("Peça a senha");
  // Na mesma venda continua valendo enquanto os valores não mudam; desconto maior pede de novo.
  await expect(quotes.updateQuote(saved.id, { ...discounted, discountAuthorizationId: auth.id })).resolves.toBeTruthy();
  await expect(quotes.updateQuote(saved.id, { ...sale({ percent: 8 }), discountAuthorizationId: auth.id })).rejects.toThrow("Peça a senha");

  for (let attempt = 0; attempt < 5; attempt += 1) await release.authorizeDiscount({ adminId: "demo-admin", password: "errada", terms }).catch(() => undefined);
  await expect(release.authorizeDiscount({ adminId: "demo-admin", password: release.DEMO_RELEASE_PASSWORD, terms })).rejects.toThrow("Muitas tentativas erradas");
});

test("o administrador cadastra a própria senha; a da demonstração deixa de valer", async () => {
  const { release, setDemoRole } = await setup();
  const terms = termsOf(sale({ percent: 2 }));
  await expect(release.setReleasePassword("12")).rejects.toThrow("pelo menos 4");
  await release.setReleasePassword("nova-senha");
  expect(await release.hasOwnReleasePassword()).toBe(true);
  const admins = await release.listReleaseAdmins();
  expect(admins.find((admin) => admin.id === "demo-admin")).toMatchObject({ hasPassword: true, demoPassword: null });
  setDemoRole("comercial");
  await expect(release.setReleasePassword("outra-senha")).rejects.toThrow("Só administradores");
  await expect(release.authorizeDiscount({ adminId: "demo-admin", password: release.DEMO_RELEASE_PASSWORD, terms })).rejects.toThrow("Senha incorreta");
  await expect(release.authorizeDiscount({ adminId: "demo-admin", password: "nova-senha", terms })).resolves.toMatchObject({ adminId: "demo-admin" });
});

test("duplicar venda com desconto pede nova liberação ao vendedor", async () => {
  const { quotes, setDemoRole } = await setup();
  const saved = await quotes.createQuote(sale({ percent: 3 }));
  setDemoRole("comercial");
  await expect(quotes.duplicateQuote(saved.id)).rejects.toThrow("precisa de nova liberação");
});

test("vendedor libera a venda bloqueada pelo crédito com a senha de um administrador, para uma venda só", async () => {
  const { quotes, release, setDemoRole, db } = await setup();
  const { setToday } = await import("../../src/demo/store/ids");
  setToday(new Date(2026, 11, 14, 12));
  const customers = await import("../../src/demo/services/customerService");
  const credit = await import("../../src/demo/services/customerCreditService");
  const { emptyCredit } = await import("../../src/domain/customers/credit");
  const customer = await customers.createCustomer({ legalName: "Cliente Travado" });
  db.write((tables) => giveActiveIe(tables, customer.id));
  await credit.saveCustomerCredit(customer.id, { ...emptyCredit, concept: "ruim" });
  const blocked = { ...sale(), status: "approved" as const, customerId: customer.id, customerName: "Cliente Travado" };

  setDemoRole("comercial");
  await expect(quotes.createQuote(blocked)).rejects.toThrow("Peça a liberação com a senha de um administrador");
  await expect(release.releaseCreditWithPassword({ customerId: customer.id, adminId: "demo-admin", password: "errada" })).rejects.toThrow("Senha incorreta. Restam 4 tentativas.");
  await expect(release.releaseCreditWithPassword({ customerId: customer.id, adminId: "demo-admin", password: release.DEMO_RELEASE_PASSWORD })).resolves.toEqual({ adminName: "Usuário Demonstração" });
  // Quem liberou é o administrador da senha, não o vendedor logado.
  expect(credit.saleRelease(db.read(), customer.id)).toMatchObject({ open: true, by: "Usuário Demonstração" });

  const saved = await quotes.createQuote(blocked);
  expect(credit.saleRelease(db.read(), customer.id)).toMatchObject({ open: false, quoteNumber: saved.quote_number });
  await expect(quotes.createQuote(blocked)).rejects.toThrow("Venda bloqueada");

  // Rascunho confirmado depois, pela lista de vendas: a mesma liberação.
  const draft = await quotes.createQuote({ ...blocked, status: "draft" });
  expect(credit.quoteCredit(db.read(), draft.id)).toMatchObject({ released: false, blocks: ["Cliente com conceito “Ruim”."] });
  await release.releaseCreditWithPassword({ customerId: customer.id, adminId: "demo-admin", password: release.DEMO_RELEASE_PASSWORD });
  await expect(quotes.advanceQuoteStatus(draft.id, "approved")).resolves.toBeUndefined();
});
