/** Tipo de venda, quem paga o frete e despesa extra: as condições combinadas em cada venda. */

export const SALE_TYPES = [
  { value: "nota", label: "Venda com nota fiscal" },
  { value: "pedido", label: "Venda pedido" },
] as const;
export type SaleType = (typeof SALE_TYPES)[number]["value"];

export const FREIGHT_PAYERS = [
  { value: "emitente", label: "Emitente (Qualinutri)" },
  { value: "destinatario", label: "Destinatário (cliente)" },
  { value: "terceiro", label: "Terceiro" },
  { value: "transportadora", label: "Transportadora" },
] as const;
export type FreightPayer = (typeof FREIGHT_PAYERS)[number]["value"];

/** Mesmo limite das colunas carrier_name e expense_description no banco. */
export const SALE_TERM_MAX_LENGTH = 120;

export type SaleTerms = {
  saleType: SaleType;
  freightPayer: FreightPayer;
  carrier: string | null;
  expenseTotal: number;
  expenseDescription: string | null;
};

/** Campos como a tela os guarda. */
export type SaleTermsForm = { saleType: SaleType; freightPayer: FreightPayer; carrier: string; expense: string; expenseDescription: string };
export const initialSaleTerms: SaleTermsForm = { saleType: "nota", freightPayer: "emitente", carrier: "", expense: "", expenseDescription: "" };

/** Colunas da venda; ausentes nas vendas de antes destes campos. */
export type SaleTermsRow = {
  sale_type?: string | null;
  freight_payer?: string | null;
  carrier_name?: string | null;
  expense_total?: number | string | null;
  expense_description?: string | null;
};

/** O frete é levado por alguém de fora, que pode ser identificado. */
export const usesCarrier = (payer: string | null | undefined) => payer === "terceiro" || payer === "transportadora";

export function toSaleTerms(form: SaleTermsForm): SaleTerms {
  const expenseTotal = Math.round((Number.parseFloat(form.expense) || 0) * 100) / 100;
  return {
    saleType: form.saleType,
    freightPayer: form.freightPayer,
    carrier: usesCarrier(form.freightPayer) ? form.carrier.trim() || null : null,
    expenseTotal,
    expenseDescription: form.expenseDescription.trim() || null,
  };
}

export function saleTermsProblem(terms: SaleTerms): { field: "carrier" | "expense" | "expenseDescription"; message: string } | null {
  if (terms.freightPayer === "transportadora" && !terms.carrier) return { field: "carrier", message: "Informe a transportadora no bloco Frete e chapa." };
  if (terms.expenseTotal < 0) return { field: "expense", message: "A despesa não pode ser negativa. Para baixar o valor, use o desconto." };
  if (terms.expenseTotal > 0 && !terms.expenseDescription) return { field: "expenseDescription", message: "Informe do que é a despesa." };
  if (!terms.expenseTotal && terms.expenseDescription) return { field: "expense", message: "Informe o valor da despesa ou apague a descrição." };
  return null;
}

export function saleTermsColumns(terms: SaleTerms | null | undefined) {
  return {
    sale_type: terms?.saleType ?? null,
    freight_payer: terms?.freightPayer ?? null,
    carrier_name: terms?.carrier ?? null,
    expense_total: terms?.expenseTotal ?? 0,
    expense_description: terms?.expenseDescription ?? null,
  };
}

/** Volta uma venda salva para a tela; a venda antiga recebe os valores iniciais. */
export function readSaleTerms(row: SaleTermsRow): SaleTermsForm {
  const expense = Number(row.expense_total) || 0;
  return {
    saleType: SALE_TYPES.find((type) => type.value === row.sale_type)?.value ?? initialSaleTerms.saleType,
    freightPayer: FREIGHT_PAYERS.find((payer) => payer.value === row.freight_payer)?.value ?? initialSaleTerms.freightPayer,
    carrier: row.carrier_name ?? "",
    expense: expense ? String(expense) : "",
    expenseDescription: row.expense_description ?? "",
  };
}

/** Textos para os documentos; null quando a venda é de antes destes campos. */
export function saleTermsText(row: SaleTermsRow | undefined) {
  const payer = FREIGHT_PAYERS.find((item) => item.value === row?.freight_payer)?.label;
  return {
    saleType: SALE_TYPES.find((item) => item.value === row?.sale_type)?.label ?? null,
    freightPayer: payer ? [payer, row?.carrier_name].filter(Boolean).join(": ") : null,
    expense: Number(row?.expense_total) || 0,
    expenseLabel: row?.expense_description ? `Despesa: ${row.expense_description}` : "Despesa",
  };
}
