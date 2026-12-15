import { expect, test } from "vitest";
import {
  authorizationFits,
  concessionTotal,
  readSaleDiscount,
  referencePrice,
  releaseReasons,
  releaseTerms,
  saleDiscountPercent,
  saleDiscountProblem,
  type DiscountAuthorization,
  type ReleaseItem,
} from "../../src/domain/quotes/saleDiscount";

const catalog = {
  paymentTermLabels: ["À vista", "30 dd"],
  paymentTermIds: ["cash", "t30"],
  products: [
    { id: "p1", group: "Rações", name: "Ração A", weightKg: 40, prices: [100, 105] },
    // Produto importado do estoque: só tem o preço à vista.
    { id: "p2", group: "Rações", name: "Ração B", weightKg: 40, prices: [80, 0] },
    { id: "p3", group: "Rações", name: "Ração C", weightKg: 40, prices: [0, 0] },
  ],
};

const item = (overrides: Partial<ReleaseItem>): ReleaseItem => ({
  productId: "p1", paymentTermId: "t30", productName: "Ração A", tableUnitPrice: 105, quantity: 10, lineDiscountPercentage: 0, productSubtotal: 1050, ...overrides,
});

test("desconto em R$ vira a porcentagem igual sobre a soma de tabela, com 4 casas como no banco", () => {
  expect(saleDiscountPercent({ mode: "percent", value: 5 }, 2000)).toBe(5);
  expect(saleDiscountPercent({ mode: "amount", value: 100 }, 3000)).toBe(3.3333);
  expect(saleDiscountPercent(null, 3000)).toBe(0);
  expect(saleDiscountProblem({ mode: "percent", value: 99 }, 1000, true)).toBe("O desconto precisa ser menor que 100%.");
  expect(saleDiscountProblem({ mode: "amount", value: 1000 }, 1000, false)).toBe("O desconto precisa ser menor que o valor dos produtos.");
  expect(saleDiscountProblem({ mode: "amount", value: 999 }, 1000, false)).toBeNull();
});

test("preço de referência: o do prazo; sem ele, o à vista; sem nenhum, não há", () => {
  expect(referencePrice(catalog, "p1", "t30")).toBe(105);
  expect(referencePrice(catalog, "p2", "t30")).toBe(80);
  expect(referencePrice(catalog, "p3", "t30")).toBeUndefined();
  expect(referencePrice(catalog, null, "t30")).toBeUndefined();
  expect(referencePrice(catalog, "p1", null)).toBe(100);
});

test("sem desconto e com preço de tabela, não pede senha", () => {
  expect(releaseReasons([item({})], false, catalog)).toEqual([]);
  // Preço acima da tabela também não.
  expect(releaseReasons([item({ tableUnitPrice: 110, productSubtotal: 1100 })], false, catalog)).toEqual([]);
});

test("todo desconto pede senha: linha, digitado, antecipado, preço abaixo da tabela e item sem preço", () => {
  const reasons = releaseReasons([
    item({ lineDiscountPercentage: 3, productSubtotal: 1018.5 }),
    item({ productId: "p2", productName: "Ração B", tableUnitPrice: 75, productSubtotal: 727.5, lineDiscountPercentage: 3 }),
    item({ productId: "p3", productName: "Ração C", tableUnitPrice: 50, productSubtotal: 485, lineDiscountPercentage: 3 }),
    item({ productId: null, productName: "Preço informado manualmente", tableUnitPrice: 20, productSubtotal: 194, lineDiscountPercentage: 3 }),
  ], true, catalog);
  expect(reasons).toEqual([
    { kind: "discount", percent: 3, amount: 31.5 + 22.5 + 15 + 6 },
    { kind: "anticipated" },
    { kind: "below_table", productName: "Ração B", tablePrice: 80, price: 75 },
    { kind: "no_price", productName: "Ração C" },
    { kind: "no_price", productName: "Preço informado manualmente" },
  ]);
});

test("o quanto a venda abre mão soma desconto e preço abaixo da tabela", () => {
  const items = [item({ tableUnitPrice: 100, lineDiscountPercentage: 2, productSubtotal: 980 })];
  // Tabela 105: 50 do preço digitado + 20 do desconto.
  expect(concessionTotal(items, catalog)).toBe(70);
  expect(releaseTerms(items, false, catalog)).toEqual({ productSubtotal: 980, concession: 70, anticipated: false });
});

test("a liberação vale para os valores aprovados, por 2 horas, e depois só para a venda em que foi usada", () => {
  const terms = { productSubtotal: 980, concession: 70, anticipated: false };
  const auth: DiscountAuthorization = { id: "a", adminId: "adm", adminName: "Admin", requestedBy: "seller", createdAt: "2026-12-15T10:00:00.000Z", quoteId: null, terms };
  const now = Date.parse("2026-12-15T11:00:00.000Z");
  expect(authorizationFits(auth, { quoteId: null, requestedBy: "seller", terms, now })).toBe(true);
  expect(authorizationFits(auth, { quoteId: null, requestedBy: "outro", terms, now })).toBe(false);
  expect(authorizationFits(auth, { quoteId: null, requestedBy: "seller", terms, now: Date.parse("2026-12-15T12:30:00.000Z") })).toBe(false);
  // Desconto maior, outro valor de produtos ou pagamento antecipado novo: pede de novo.
  expect(authorizationFits(auth, { quoteId: null, requestedBy: "seller", terms: { ...terms, concession: 80 }, now })).toBe(false);
  expect(authorizationFits(auth, { quoteId: null, requestedBy: "seller", terms: { ...terms, productSubtotal: 1200 }, now })).toBe(false);
  expect(authorizationFits(auth, { quoteId: null, requestedBy: "seller", terms: { ...terms, anticipated: true }, now })).toBe(false);
  const bound = { ...auth, quoteId: "q1" };
  expect(authorizationFits(bound, { quoteId: "q1", requestedBy: "seller", terms, now: Date.parse("2026-12-20T10:00:00.000Z") })).toBe(true);
  expect(authorizationFits(bound, { quoteId: null, requestedBy: "seller", terms, now })).toBe(false);
});

test("lê o desconto gravado e ignora o que não é desconto", () => {
  expect(readSaleDiscount({ mode: "amount", value: "150.5", line_name: null })).toEqual({ mode: "amount", value: 150.5, lineName: null });
  expect(readSaleDiscount({ mode: "percent", value: 3, line_name: "Linha A" })).toEqual({ mode: "percent", value: 3, lineName: "Linha A" });
  expect(readSaleDiscount({ mode: "outro", value: 3 })).toBeNull();
  expect(readSaleDiscount(null)).toBeNull();
});
