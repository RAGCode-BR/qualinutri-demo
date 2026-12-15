import type { CommercialData } from "../../types/commercial";
import { TYPED_DISCOUNT, type DiscountFormState, type FreightFormState, type ItemFormState, type OrderItem } from "./calculator.types";

type Catalog = Pick<CommercialData, "products" | "paymentTermLabels" | "discountLines">;

function remapIndex<T>(index: string, previous: readonly T[], next: readonly T[], key: (entry: T) => string) {
  if (index === "") return "";
  const entry = previous[Number(index)];
  if (!entry) return "";
  const found = next.findIndex((candidate) => key(candidate) === key(entry));
  return found >= 0 ? String(found) : "";
}

/**
 * A calculadora guarda produto, prazo e linha de desconto pela posição na
 * lista. Quando o catálogo é atualizado, as posições podem mudar; aqui cada
 * seleção é reencontrada pelo nome. Valores já adicionados ao pedido (preço,
 * peso) não mudam.
 */
export function remapCatalogSelections(
  previous: Catalog,
  next: Catalog,
  items: OrderItem[],
  itemForm: ItemFormState,
): { items: OrderItem[]; itemForm: ItemFormState } {
  const productKey = (product: Catalog["products"][number]) => product.name;
  const termKey = (term: string) => term;

  const remappedItems = items.map((item) => ({
    ...item,
    productIndex: remapIndex(item.productIndex, previous.products, next.products, productKey),
    paymentTermIndex: remapIndex(item.paymentTermIndex, previous.paymentTermLabels, next.paymentTermLabels, termKey),
  }));

  return {
    items: remappedItems,
    itemForm: {
      ...itemForm,
      productIndex: remapIndex(itemForm.productIndex, previous.products, next.products, productKey),
      paymentTermIndex: remapIndex(itemForm.paymentTermIndex, previous.paymentTermLabels, next.paymentTermLabels, termKey),
    },
  };
}

/**
 * A linha da política escolhida no desconto da venda é reencontrada pelo nome.
 * Se foi excluída, o desconto continua com o mesmo valor, como digitado.
 */
export function remapDiscountLine(previous: Catalog, next: Catalog, form: DiscountFormState): DiscountFormState {
  if (form.lineIndex === "" || form.lineIndex === TYPED_DISCOUNT) return form;
  const lineIndex = remapIndex(form.lineIndex, previous.discountLines, next.discountLines, (line) => line.name);
  const line = next.discountLines[Number(lineIndex)];
  // Linha excluída, ou com outro percentual agora: o desconto fica como estava, como digitado.
  if (lineIndex === "" || (line.percentage !== null && String(line.percentage) !== form.value)) return { ...form, lineIndex: TYPED_DISCOUNT };
  return lineIndex === form.lineIndex ? form : { ...form, lineIndex };
}

type FreightCatalog = Pick<CommercialData, "juaraFreightRates" | "regionalFreightRates">;

/** A faixa ou cidade de frete escolhida é reencontrada pelo nome; se sumiu, o frete é desmarcado. */
export function remapFreightSelection(previous: FreightCatalog, next: FreightCatalog, form: FreightFormState): FreightFormState {
  if (form.table === "" || form.rangeIndex === "") return form;
  const rangeIndex = form.table === "juara"
    ? remapIndex(form.rangeIndex, previous.juaraFreightRates, next.juaraFreightRates, (rate) => rate.distance)
    : remapIndex(form.rangeIndex, previous.regionalFreightRates, next.regionalFreightRates, (rate) => rate.location);
  return rangeIndex === "" ? { ...form, table: "", rangeIndex: "" } : { ...form, rangeIndex };
}
