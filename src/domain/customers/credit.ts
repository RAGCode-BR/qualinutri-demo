import type { Json } from "../../types/database.types";
import { formatMoneyInput, parseMoney } from "../money/brazilianMoney";
import { isRealDate, optionLabel } from "./identification";

/** Regras da aba "Crédito": limite, conceito e travas da venda, iguais na tela e nos serviços. */

export const CREDIT_CONCEPTS = [
  { value: "bom", label: "Bom" },
  { value: "atraso", label: "Paga em atraso" },
  { value: "ruim", label: "Ruim" },
  { value: "avista", label: "Só à vista" },
  { value: "bloqueado", label: "Bloqueado" },
];

/** A equipe reavalia o crédito a cada 90 dias. */
export const REVIEW_DAYS = 90;

/** Campos como o formulário os guarda: texto vazio significa "não informado". */
export const emptyCredit = {
  limit: "", concept: "", reviewed_on: "", block_days: "", guarantor_id: "",
  annual_income: "", land_value: "", cattle_value: "",
  /** Motivo da aprovação do limite: vai para o histórico, não fica no cadastro. */
  limit_reason: "",
  skip_overdue: false, cash_only: false, always_released: false,
};
export type CustomerCredit = typeof emptyCredit;
export type CreditField = keyof CustomerCredit;
export type CreditProblem = { block: "credit"; field: CreditField; message: string };

const MONEY: readonly string[] = ["limit", "annual_income", "land_value", "cattle_value"] satisfies CreditField[];

export function toCredit(value: Json | null | undefined): CustomerCredit {
  const source = value && typeof value === "object" && !Array.isArray(value) ? value : {};
  return Object.fromEntries(Object.entries(emptyCredit).map(([field, blank]) => {
    const item = source[field];
    if (typeof blank === "boolean") return [field, item === true];
    if (typeof item === "number") return [field, MONEY.includes(field) ? formatMoneyInput(item) : String(item).replace(".", ",")];
    return [field, typeof item === "string" ? item : blank];
  })) as CustomerCredit;
}

/** Limite novo, ou alterado, que precisa ser registrado como aprovação. */
export function limitChanged(credit: CustomerCredit, previous: CustomerCredit | null) {
  const value = (text: string) => text.trim() ? parseMoney(text) : null;
  return value(credit.limit) !== value(previous?.limit ?? "");
}

/**
 * Erros de preenchimento; o que já estava gravado só é conferido quando a pessoa mexe.
 * `suggested` é o limite calculado: aprovar outro valor pede o motivo.
 */
export function creditProblems(credit: CustomerCredit, previous: CustomerCredit | null, today: string, suggested: number | null = null): CreditProblem[] {
  const problems: CreditProblem[] = [];
  const add = (field: CreditField, message: string) => problems.push({ block: "credit", field, message });
  const check = (field: CreditField) => Boolean(String(credit[field]).trim()) && credit[field] !== previous?.[field];

  if (check("limit") && parseMoney(credit.limit) === null) add("limit", "Valor inválido. Exemplo: 3.000,00.");
  else if (credit.limit.trim() && suggested !== null && limitChanged(credit, previous) && parseMoney(credit.limit) !== suggested && !credit.limit_reason.trim()) {
    add("limit_reason", "Conte por que o limite é diferente do sugerido.");
  }
  for (const field of ["annual_income", "land_value", "cattle_value"] as const) {
    if (check(field) && parseMoney(credit[field]) === null) add(field, "Valor inválido. Exemplo: 30.000,00.");
  }
  if (check("reviewed_on") && (!isRealDate(credit.reviewed_on) || credit.reviewed_on > today)) add("reviewed_on", "Informe uma data válida, até hoje.");
  if (check("block_days") && !/^\d{1,3}$/.test(credit.block_days.trim())) add("block_days", "Use só o número de dias, até 999.");
  return problems;
}

/**
 * Coluna `terms` da tabela customer_credit: só o que foi preenchido.
 * Campos antigos que saíram do cadastro (risco, descontos, vencimento, observação) são descartados ao salvar.
 */
export function creditTerms(credit: CustomerCredit): { [key: string]: Json } {
  return Object.fromEntries(Object.entries(credit).flatMap(([field, value]): [string, Json][] => {
    if (!(field in emptyCredit)) return [];
    if (typeof value === "boolean") return value ? [[field, true]] : [];
    const text = value.trim();
    if (!text || field === "limit_reason") return [];
    if (MONEY.includes(field)) return [[field, parseMoney(text)]];
    if (field === "block_days") return [[field, Number(text)]];
    return [[field, text]];
  }));
}

/** O que o cliente deve hoje, somado dos títulos a receber. */
export type CreditPosition = { openAmount: number; lateAmount: number; lateTitles: number; maxLate: number };

const reais = (value: number) => `R$ ${formatMoneyInput(value)}`;
const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

const limitOf = (credit: CustomerCredit) => credit.limit.trim() ? parseMoney(credit.limit) : null;

/** Quanto ainda cabe no limite; null quando o cliente não tem limite definido. Negativo quando já passou. */
export function availableCredit(credit: CustomerCredit, position: CreditPosition): number | null {
  const limit = limitOf(credit);
  return limit === null ? null : Math.round((limit - position.openAmount) * 100) / 100;
}

/**
 * Motivos que impedem confirmar a venda; lista vazia quando pode vender.
 * Atraso bloqueia qualquer venda. O limite e o "só à vista" valem para venda a prazo.
 */
export function creditBlocks(credit: CustomerCredit, position: CreditPosition, sale: { cash: boolean; total: number }): string[] {
  if (credit.always_released) return [];
  const reasons: string[] = [];
  // "Ruim" e "Bloqueado" travam qualquer venda, até à vista; só a liberação passa.
  if (credit.concept === "bloqueado" || credit.concept === "ruim") reasons.push(`Cliente com conceito “${optionLabel(CREDIT_CONCEPTS, credit.concept)}”.`);
  if (!credit.skip_overdue && position.lateTitles > 0 && position.maxLate > Number(credit.block_days || 0)) {
    reasons.push(`${plural(position.lateTitles, "parcela em atraso", "parcelas em atraso")}, somando ${reais(position.lateAmount)} (a mais antiga há ${plural(position.maxLate, "dia", "dias")}).`);
  }
  if (sale.cash) return reasons;
  if (credit.cash_only || credit.concept === "avista") reasons.push("Este cliente só compra à vista.");
  const available = availableCredit(credit, position);
  if (available !== null && sale.total > available) {
    reasons.push(`Limite de crédito de ${reais(limitOf(credit)!)} ultrapassado em ${reais(sale.total - available)}, já contando ${reais(position.openAmount)} em aberto.`);
  }
  return reasons;
}

/** Conceito que vale hoje: com parcela vencida passa a "Em atraso" sozinho e volta ao do cadastro quando ela é paga. */
export function currentConcept(credit: CustomerCredit, position: CreditPosition): string | null {
  if (position.lateTitles > 0 && credit.concept !== "bloqueado") return "Em atraso";
  return optionLabel(CREDIT_CONCEPTS, credit.concept) || null;
}

/** Dia em que o crédito deve ser reavaliado. */
export function nextReview(reviewedOn: string): string | null {
  if (!isRealDate(reviewedOn)) return null;
  const date = new Date(`${reviewedOn}T12:00:00`);
  date.setDate(date.getDate() + REVIEW_DAYS);
  return date.toLocaleDateString("sv-SE");
}
