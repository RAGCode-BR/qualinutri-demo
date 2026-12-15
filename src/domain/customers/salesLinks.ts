import type { Json } from "../../types/database.types";
import { hasPaymentModeChoice, paymentTermCondition, type PaymentMode } from "../payment/paymentTerm";

/** Regras da aba "Tabelas" do cadastro de clientes: o que a venda já traz pronto para este cliente. */

/** Quem cobra o título. */
export const COLLECTORS = [
  { value: "carteira", label: "Carteira (sem banco)" },
  { value: "sicoob", label: "Sicoob" },
  { value: "itau", label: "Itaú" },
];
export const PAYMENT_MODES: { value: PaymentMode; label: string }[] = [{ value: "installments", label: "Parcelado" }, { value: "single", label: "Direto" }];

/** Campos como o formulário os guarda: texto vazio significa "não informado". */
export const emptySalesLinks = {
  seller_id: "", second_seller_id: "", payment_term: "", payment_mode: "", collector: "",
  cost_center: "", carrier: "", veterinarian: "", visit_folder: "", price_table: "",
};
export type CustomerSalesLinks = typeof emptySalesLinks;
export type SalesLinkField = keyof CustomerSalesLinks;
export type SalesLinkProblem = { block: "salesLinks"; field: SalesLinkField; message: string };

/** Campos de texto que sugerem o que já foi usado em outros clientes. */
export const SUGGESTED_LINKS = ["cost_center", "carrier", "veterinarian", "visit_folder", "price_table"] as const;
export type SuggestedLink = (typeof SUGGESTED_LINKS)[number];

/** Cadastros de antes desta aba não têm estas colunas. */
export type SalesLinkRow = { seller_id?: string | null; second_seller_id?: string | null; sales_defaults?: Json | null };

export function toSalesLinks(row: SalesLinkRow | null | undefined): CustomerSalesLinks {
  const source = row?.sales_defaults && typeof row.sales_defaults === "object" && !Array.isArray(row.sales_defaults) ? row.sales_defaults : {};
  const saved = Object.fromEntries(Object.keys(emptySalesLinks).map((field) => [field, typeof source[field] === "string" ? source[field] : ""])) as CustomerSalesLinks;
  return { ...saved, seller_id: row?.seller_id ?? "", second_seller_id: row?.second_seller_id ?? "" };
}

export function salesLinkProblems(links: CustomerSalesLinks): SalesLinkProblem[] {
  const problem = (message: string): SalesLinkProblem[] => [{ block: "salesLinks", field: "second_seller_id", message }];
  if (!links.second_seller_id) return [];
  if (!links.seller_id) return problem("Escolha primeiro o vendedor fixo.");
  return links.second_seller_id === links.seller_id ? problem("Escolha alguém diferente do vendedor fixo.") : [];
}

/** Trocar os vendedores do cliente é só para administradores. */
export const sellersChanged = (links: CustomerSalesLinks, saved: SalesLinkRow | null) =>
  links.seller_id !== (saved?.seller_id ?? "") || links.second_seller_id !== (saved?.second_seller_id ?? "");

/** Colunas da tabela customers. */
export function salesLinkColumns(links: CustomerSalesLinks): { seller_id: string | null; second_seller_id: string | null; sales_defaults: Json } {
  const { seller_id, second_seller_id, ...rest } = links;
  const kept = Object.entries({ ...rest, payment_mode: hasPaymentModeChoice(rest.payment_term) ? rest.payment_mode : "" })
    .flatMap(([field, value]): [string, string][] => value.trim() ? [[field, value.trim()]] : []);
  return { seller_id: seller_id || null, second_seller_id: second_seller_id || null, sales_defaults: kept.length ? Object.fromEntries(kept) : null };
}

/** "Parcelado em 3x: 30/60/90 dias", "30 dd"… */
export const paymentText = (links: CustomerSalesLinks) => links.payment_term && paymentTermCondition(links.payment_term, (links.payment_mode || null) as PaymentMode | null);
