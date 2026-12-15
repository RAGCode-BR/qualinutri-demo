import type { CurrentOrderItem, LoadType } from "../../domain";

export type OrderItem = CurrentOrderItem & {
  id: number;
  unit?: string;
  productIndex: string;
  /** Prazo do orçamento no momento em que o item foi gravado (é o mesmo para todos). */
  paymentTermIndex: string;
  /**
   * Preço veio da tabela do catálogo (não foi digitado). Ao trocar o prazo do
   * orçamento, só esses itens recebem o preço da nova coluna.
   */
  priceFromTable?: boolean;
  /**
   * Linha da política escolhida no desconto da venda. O desconto é da venda
   * inteira: lineDiscountPercentage é o mesmo em todos os itens e é calculado
   * na hora (os itens guardados na calculadora ficam com 0).
   */
  discountLineIndex?: string;
  /** Categoria do produto no momento em que o item foi adicionado. */
  categoryName?: string | null;
};

export type ItemFormState = {
  productIndex: string;
  paymentTermIndex: string;
  tableUnitPrice: string;
  quantity: string;
  bagWeightKg: string;
};

export type FreightFormState = {
  table: "" | "juara" | "regional";
  rangeIndex: string;
  loadType: LoadType;
};

/** Desconto digitado sem linha da política (quando o catálogo não tem "Outro / personalizado"). */
export const TYPED_DISCOUNT = "typed";

/** Desconto na venda inteira, escolhido na hora da venda. */
export type DiscountFormState = {
  mode: "percent" | "amount";
  value: string;
  /** "" sem desconto; posição da linha da política; ou TYPED_DISCOUNT. */
  lineIndex: string;
};
