import { describe, expect, it } from "vitest";
import { remapCatalogSelections, remapFreightSelection } from "../../src/features/calculator/remapCatalogSelections";
import { remapDiscountLine } from "../../src/features/calculator/remapCatalogSelections";
import { TYPED_DISCOUNT, type ItemFormState, type OrderItem } from "../../src/features/calculator/calculator.types";
import type { DiscountLine, Product } from "../../src/types/commercial";

const product = (name: string): Product => ({ name, group: "Rações", weightKg: 40, prices: [10, 11] });
const terms = ["à vista", "30 dd"];
const lines: DiscountLine[] = [
  { name: "Linha A", percentage: 5 },
  { name: "Linha B", percentage: 8 },
  { name: "Outro / personalizado", percentage: null },
];

const previous = { products: [product("Alfa"), product("Beta"), product("Gama")], paymentTermLabels: terms, discountLines: lines };

const item = (overrides: Partial<OrderItem>): OrderItem => ({
  id: 1,
  name: "Beta",
  productIndex: "1",
  paymentTermIndex: "1",
  tableUnitPrice: 11,
  quantity: 10,
  weightKg: 40,
  lineDiscountPercentage: 0,
  ...overrides,
});

const form: ItemFormState = {
  productIndex: "2",
  paymentTermIndex: "0",
  tableUnitPrice: "10",
  quantity: "1",
  bagWeightKg: "40",
};

describe("atualização do catálogo com a calculadora aberta", () => {
  it("reencontra produto e linha pelo nome quando a posição muda", () => {
    const next = { ...previous, products: [product("Beta"), product("Gama")] };
    const result = remapCatalogSelections(previous, next, [item({})], form);
    expect(result.items[0].productIndex).toBe("0");
    expect(result.itemForm.productIndex).toBe("1");
  });

  it("mantém preço e quantidade já adicionados; produto excluído vira preço manual", () => {
    const next = { ...previous, products: [product("Alfa"), product("Gama")] };
    const result = remapCatalogSelections(previous, next, [item({})], form);
    expect(result.items[0]).toMatchObject({ productIndex: "", tableUnitPrice: 11, quantity: 10 });
    expect(result.itemForm.paymentTermIndex).toBe("0");
  });
});

describe("linha da política no desconto da venda", () => {
  it("reencontra a linha pelo nome quando a posição muda", () => {
    const next = { ...previous, discountLines: [lines[1], lines[2]] };
    expect(remapDiscountLine(previous, next, { mode: "percent", value: "8", lineIndex: "1" })).toEqual({ mode: "percent", value: "8", lineIndex: "0" });
  });

  it("linha excluída ou com outro percentual: o desconto fica igual, como digitado", () => {
    const removed = { ...previous, discountLines: [lines[0], lines[2]] };
    expect(remapDiscountLine(previous, removed, { mode: "percent", value: "8", lineIndex: "1" })).toEqual({ mode: "percent", value: "8", lineIndex: TYPED_DISCOUNT });
    const changed = { ...previous, discountLines: [lines[0], { name: "Linha B", percentage: 12 }, lines[2]] };
    expect(remapDiscountLine(previous, changed, { mode: "percent", value: "8", lineIndex: "1" }).lineIndex).toBe(TYPED_DISCOUNT);
  });
});

describe("faixa de frete com a calculadora aberta", () => {
  const juara = (distance: string) => ({ distance, bag25: 1, bag30: 1, bag40: 1, closedPerTon: 10 });
  const regional = (location: string) => ({ location, fractionalPerTon: null, closedPerTon: 10 });
  const before = { juaraFreightRates: [juara("Até 25 km"), juara("26 a 45 km")], regionalFreightRates: [regional("Brasnorte"), regional("Juína")] };

  it("reencontra a faixa pelo nome quando a posição muda", () => {
    const after = { ...before, regionalFreightRates: [regional("Juína")] };
    expect(remapFreightSelection(before, after, { table: "regional", rangeIndex: "1", loadType: "closed" }))
      .toEqual({ table: "regional", rangeIndex: "0", loadType: "closed" });
  });

  it("desmarca o frete quando a faixa escolhida foi excluída", () => {
    const after = { ...before, juaraFreightRates: [juara("Até 25 km")] };
    expect(remapFreightSelection(before, after, { table: "juara", rangeIndex: "1", loadType: "fractional" }))
      .toEqual({ table: "", rangeIndex: "", loadType: "fractional" });
  });
});
