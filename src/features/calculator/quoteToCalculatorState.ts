import type { CommercialData } from "../../types/commercial";
import { readSaleDiscount, roundPercent } from "../../domain/quotes/saleDiscount";
import { TYPED_DISCOUNT, type DiscountFormState, type FreightFormState, type OrderItem } from "./calculator.types";

/** Campos do orçamento salvo usados para reabrir na calculadora. */
export type SavedQuoteForEditing = {
  anticipated_payment: boolean;
  freight_table_name_snapshot: string | null;
  freight_zone_snapshot: string | null;
  load_type_snapshot: string | null;
  handling_rate_per_ton_snapshot: number | string;
  handling_total: number | string;
  /** Desconto escolhido na venda; ausente nas vendas antigas (desconto por item). */
  sale_discount?: unknown;
};

export type SavedQuoteItemForEditing = {
  display_order: number;
  unit_snapshot?: string;
  product_name_snapshot: string;
  payment_term_snapshot: string | null;
  table_unit_price: number | string;
  quantity: number;
  weight_kg_snapshot: number | string;
  line_discount_percentage: number | string;
  category_name_snapshot?: string | null;
};

export type CalculatorState = {
  items: OrderItem[];
  /** Prazo do orçamento: o dos itens (todos os orçamentos usam um prazo só). */
  paymentTermIndex: string;
  freightForm: FreightFormState;
  discount: DiscountFormState;
  anticipatedPayment: boolean;
  handlingEnabled: boolean;
  handlingRatePerTon: string;
};

type CatalogForEditing = Pick<CommercialData, "products" | "paymentTermLabels" | "discountLines" | "juaraFreightRates" | "regionalFreightRates">;

function indexOrEmpty(index: number) {
  return index >= 0 ? String(index) : "";
}

/**
 * O orçamento guarda produto e prazo pelo nome, então a correspondência com o
 * catálogo atual é feita por nome. Preços, pesos e descontos voltam como foram
 * salvos; o frete é recalculado pela calculadora com a tabela vigente.
 */
export function quoteToCalculatorState(
  quote: SavedQuoteForEditing,
  quoteItems: SavedQuoteItemForEditing[],
  catalog: CatalogForEditing,
  firstItemId: number,
): CalculatorState {
  const sorted = [...quoteItems].sort((a, b) => a.display_order - b.display_order);
  const items = sorted.map<OrderItem>((item, position) => ({
    id: firstItemId + position,
    name: item.product_name_snapshot,
    unit: item.unit_snapshot ?? "SC",
    productIndex: indexOrEmpty(catalog.products.findIndex((product) => product.name === item.product_name_snapshot)),
    paymentTermIndex: indexOrEmpty(catalog.paymentTermLabels.findIndex((label) => label === item.payment_term_snapshot)),
    tableUnitPrice: Number(item.table_unit_price),
    priceFromTable: false,
    quantity: item.quantity,
    weightKg: Number(item.weight_kg_snapshot),
    // O desconto é da venda: volta no bloco Desconto, não no item.
    lineDiscountPercentage: 0,
    categoryName: item.category_name_snapshot ?? null,
  }));

  const tableName = quote.freight_table_name_snapshot?.toLowerCase();
  const table: FreightFormState["table"] = tableName === "juara" ? "juara" : tableName === "regional" ? "regional" : "";
  const rangeIndex = table === "juara"
    ? catalog.juaraFreightRates.findIndex((rate) => rate.distance === quote.freight_zone_snapshot)
    : table === "regional"
      ? catalog.regionalFreightRates.findIndex((rate) => rate.location === quote.freight_zone_snapshot)
      : -1;

  // Prazo do orçamento: o mais usado entre os itens (na prática, todos têm o mesmo).
  const counts = new Map<string, number>();
  for (const item of items) if (item.paymentTermIndex !== "") counts.set(item.paymentTermIndex, (counts.get(item.paymentTermIndex) ?? 0) + 1);
  const paymentTermIndex = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "";
  // Preço igual ao da tabela vigente nesse prazo conta como "da tabela"; os demais ficam como foram salvos.
  for (const item of items) {
    const price = item.productIndex === "" || paymentTermIndex === "" ? undefined : catalog.products[Number(item.productIndex)]?.prices[Number(paymentTermIndex)];
    item.priceFromTable = price !== undefined && price.toFixed(2) === item.tableUnitPrice.toFixed(2);
    item.paymentTermIndex = paymentTermIndex;
  }

  return {
    items,
    paymentTermIndex,
    discount: savedDiscount(quote.sale_discount, sorted, catalog),
    freightForm: {
      table: rangeIndex >= 0 ? table : "",
      rangeIndex: rangeIndex >= 0 ? String(rangeIndex) : "",
      loadType: quote.load_type_snapshot === "closed" ? "closed" : "fractional",
    },
    anticipatedPayment: quote.anticipated_payment,
    handlingEnabled: Number(quote.handling_total) > 0,
    handlingRatePerTon: String(Number(quote.handling_rate_per_ton_snapshot)),
  };
}

/**
 * Desconto da venda salva. Vendas antigas tinham desconto por item: se todos
 * têm o mesmo percentual ele volta em %; se eram diferentes, volta o total em R$.
 */
function savedDiscount(saved: unknown, items: SavedQuoteItemForEditing[], catalog: CatalogForEditing): DiscountFormState {
  const discount = readSaleDiscount(saved);
  if (discount) {
    // A linha só volta se ainda tiver o mesmo percentual (ou for a personalizada).
    const lineIndex = discount.lineName ? catalog.discountLines.findIndex((line) => line.name === discount.lineName
      && (line.percentage === null || (discount.mode === "percent" && line.percentage === discount.value))) : -1;
    return { mode: discount.mode, value: String(discount.value), lineIndex: lineIndex >= 0 ? String(lineIndex) : TYPED_DISCOUNT };
  }
  const percents = items.map((item) => Number(item.line_discount_percentage) || 0);
  if (!percents.some((percent) => percent > 0)) return { mode: "percent", value: "", lineIndex: "" };
  if (percents.every((percent) => percent === percents[0])) {
    const percent = roundPercent(percents[0]);
    const lineIndex = catalog.discountLines.findIndex((line) => line.percentage === percent);
    return { mode: "percent", value: String(percent), lineIndex: lineIndex >= 0 ? String(lineIndex) : TYPED_DISCOUNT };
  }
  const amount = items.reduce((total, item, index) => total + Number(item.table_unit_price) * item.quantity * percents[index] / 100, 0);
  return { mode: "amount", value: (Math.round(amount * 100) / 100).toFixed(2), lineIndex: TYPED_DISCOUNT };
}
