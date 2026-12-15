import type { CommercialData } from "../../types/commercial";

/**
 * Desconto dado na venda inteira, escolhido na hora da venda: em porcentagem ou
 * em reais. A linha da política, quando escolhida, só preenche a porcentagem.
 */
export type SaleDiscount = {
  mode: "percent" | "amount";
  value: number;
  /** Linha da política de descontos usada como ponto de partida (nome, para o histórico). */
  lineName?: string | null;
};

/** O banco guarda a porcentagem com 4 casas (numeric(7,4)). */
const PERCENT_DECIMALS = 4;

export function roundPercent(value: number) {
  const factor = 10 ** PERCENT_DECIMALS;
  return Math.round(value * factor) / factor;
}

function roundCents(value: number) {
  return Math.round(value * 100) / 100;
}

/** Soma dos produtos pelo preço de tabela, antes de qualquer desconto. */
export function tableSubtotal(items: readonly { tableUnitPrice: number; quantity: number }[]) {
  return items.reduce((total, item) => total + item.tableUnitPrice * item.quantity, 0);
}

/**
 * Porcentagem aplicada igualmente em todos os itens. Desconto em reais vira a
 * porcentagem equivalente sobre a soma de tabela (o banco grava por item).
 */
export function saleDiscountPercent(discount: SaleDiscount | null, subtotal: number) {
  if (!discount || !(discount.value > 0)) return 0;
  const percent = discount.mode === "percent" ? discount.value : subtotal > 0 ? (discount.value / subtotal) * 100 : 0;
  return roundPercent(Math.min(Math.max(percent, 0), 100));
}

/** Problema no desconto digitado, ou null. */
export function saleDiscountProblem(discount: SaleDiscount | null, subtotal: number, anticipated: boolean): string | null {
  if (!discount || discount.value === 0) return null;
  if (!Number.isFinite(discount.value) || discount.value < 0) return "Informe um desconto maior que zero.";
  const anticipatedPercent = anticipated ? 1.5 : 0;
  if (discount.mode === "percent" && discount.value + anticipatedPercent >= 100) return "O desconto precisa ser menor que 100%.";
  if (discount.mode === "amount" && subtotal > 0 && discount.value >= subtotal * (1 - anticipatedPercent / 100)) return "O desconto precisa ser menor que o valor dos produtos.";
  return null;
}

/** Preço de referência por produto e prazo, como está no catálogo da venda. */
type Catalog = Pick<CommercialData, "products" | "paymentTermLabels" | "paymentTermIds">;

function cashColumn(labels: readonly string[]) {
  return labels.findIndex((label) => label.trim().toLowerCase() === "à vista");
}

/**
 * Preço da tabela para o produto no prazo; sem preço nesse prazo, vale o à
 * vista. undefined quando o produto não tem preço cadastrado.
 */
export function referencePrice(catalog: Catalog, productId: string | null, paymentTermId: string | null): number | undefined {
  if (!productId) return undefined;
  const product = catalog.products.find((entry) => entry.id === productId);
  if (!product) return undefined;
  const ids = catalog.paymentTermIds ?? [];
  const column = paymentTermId ? ids.indexOf(paymentTermId) : -1;
  const termPrice = column >= 0 ? product.prices[column] : undefined;
  if (termPrice !== undefined && termPrice > 0) return termPrice;
  const cash = cashColumn(catalog.paymentTermLabels);
  const cashPrice = cash >= 0 ? product.prices[cash] : undefined;
  return cashPrice !== undefined && cashPrice > 0 ? cashPrice : undefined;
}

/** Item da venda já calculado, como vai para o banco. */
export type ReleaseItem = {
  productId: string | null;
  paymentTermId: string | null;
  productName: string;
  tableUnitPrice: number;
  quantity: number;
  lineDiscountPercentage: number;
  productSubtotal: number;
};

export type ReleaseReason =
  | { kind: "discount"; percent: number; amount: number }
  | { kind: "anticipated" }
  | { kind: "below_table"; productName: string; tablePrice: number; price: number }
  | { kind: "no_price"; productName: string };

/**
 * O que precisa da senha de um administrador nesta venda: qualquer desconto
 * (da política, digitado ou o 1,5% do pagamento antecipado), preço abaixo da
 * tabela e item sem preço cadastrado (o vendedor é quem diz o preço).
 */
export function releaseReasons(items: readonly ReleaseItem[], anticipated: boolean, catalog: Catalog): ReleaseReason[] {
  const reasons: ReleaseReason[] = [];
  const percent = Math.max(0, ...items.map((item) => item.lineDiscountPercentage));
  if (percent > 0) {
    const amount = items.reduce((total, item) => total + item.tableUnitPrice * item.quantity * item.lineDiscountPercentage / 100, 0);
    reasons.push({ kind: "discount", percent, amount: roundCents(amount) });
  }
  if (anticipated) reasons.push({ kind: "anticipated" });
  for (const item of items) {
    const reference = referencePrice(catalog, item.productId, item.paymentTermId);
    if (reference === undefined) reasons.push({ kind: "no_price", productName: item.productName });
    else if (roundCents(item.tableUnitPrice) < roundCents(reference)) reasons.push({ kind: "below_table", productName: item.productName, tablePrice: reference, price: item.tableUnitPrice });
  }
  return reasons;
}

/**
 * Quanto a venda abre mão em relação à tabela: o desconto mais a diferença dos
 * preços digitados abaixo da tabela. Preço acima da tabela não compensa desconto.
 */
export function concessionTotal(items: readonly ReleaseItem[], catalog: Catalog) {
  return roundCents(items.reduce((total, item) => {
    const reference = referencePrice(catalog, item.productId, item.paymentTermId);
    const listPrice = reference !== undefined && reference > item.tableUnitPrice ? reference : item.tableUnitPrice;
    return total + listPrice * item.quantity - item.productSubtotal;
  }, 0));
}

/**
 * O que o administrador liberou. Mudou o valor dos produtos, o quanto se abre
 * mão ou o pagamento antecipado, a senha é pedida de novo.
 */
export type ReleaseTerms = { productSubtotal: number; concession: number; anticipated: boolean };

export function releaseTerms(items: readonly ReleaseItem[], anticipated: boolean, catalog: Catalog): ReleaseTerms {
  return {
    productSubtotal: roundCents(items.reduce((total, item) => total + item.productSubtotal, 0)),
    concession: concessionTotal(items, catalog),
    anticipated,
  };
}

/** A liberação gravada vale para estes valores (1 centavo de folga para arredondamento). */
export function termsMatch(approved: ReleaseTerms, current: ReleaseTerms) {
  return approved.anticipated === current.anticipated
    && Math.abs(approved.productSubtotal - current.productSubtotal) <= 0.01
    && current.concession <= approved.concession + 0.01;
}

/** Liberação dada por um administrador, ligada a uma venda só. */
export type DiscountAuthorization = {
  id: string;
  adminId: string;
  adminName: string;
  requestedBy: string;
  createdAt: string;
  quoteId: string | null;
  terms: ReleaseTerms;
};

/** Uma liberação ainda não usada vale por 2 horas. */
export const RELEASE_VALID_MS = 2 * 60 * 60 * 1000;
/** Tentativas erradas antes de esperar. */
export const RELEASE_MAX_FAILURES = 5;
export const RELEASE_LOCK_MS = 15 * 60 * 1000;
export const RELEASE_PASSWORD_MIN_LENGTH = 4;
export const RELEASE_PASSWORD_MAX_LENGTH = 64;

export function releasePasswordProblem(password: string): string | null {
  if (password.length < RELEASE_PASSWORD_MIN_LENGTH) return `A senha de liberação precisa ter pelo menos ${RELEASE_PASSWORD_MIN_LENGTH} caracteres.`;
  if (password.length > RELEASE_PASSWORD_MAX_LENGTH) return `A senha de liberação aceita até ${RELEASE_PASSWORD_MAX_LENGTH} caracteres.`;
  return null;
}

/**
 * A liberação serve para esta venda: é do mesmo vendedor, ainda não foi usada
 * em outra venda (ou é desta), não venceu e cobre os valores atuais.
 */
export function authorizationFits(auth: DiscountAuthorization, input: { quoteId: string | null; requestedBy: string; terms: ReleaseTerms; now: number }) {
  if (auth.quoteId !== null) return auth.quoteId === input.quoteId && termsMatch(auth.terms, input.terms);
  return auth.requestedBy === input.requestedBy
    && input.now - Date.parse(auth.createdAt) <= RELEASE_VALID_MS
    && termsMatch(auth.terms, input.terms);
}

/** Lê o desconto gravado na venda (coluna sale_discount); ausente nas vendas antigas. */
export function readSaleDiscount(value: unknown): SaleDiscount | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as { mode?: unknown; value?: unknown; line_name?: unknown; lineName?: unknown };
  const amount = Number(raw.value);
  if ((raw.mode !== "percent" && raw.mode !== "amount") || !(amount > 0)) return null;
  const lineName = typeof raw.line_name === "string" ? raw.line_name : typeof raw.lineName === "string" ? raw.lineName : null;
  return { mode: raw.mode, value: amount, lineName };
}
