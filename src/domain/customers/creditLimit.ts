import type { Json } from "../../types/database.types";
import { formatMoneyInput, parseMoney } from "../money/brazilianMoney";
import { nextReview, type CustomerCredit } from "./credit";
import { hasSpouse, type CustomerPersonal } from "./personal";
import type { CustomerReferences } from "./references";

/** Sugestão de limite de crédito: uma conta aberta sobre o cadastro. Quem decide é sempre o administrador. */

/** Números da regra, alterados na página de Crédito. */
export const defaultLimitPolicy = {
  /** % da renda mensal, já sem o aluguel. */
  income_share: 30,
  /** % do patrimônio, ou de terra e gado. */
  asset_share: 1,
  /** % a mais para quem tem casa própria. */
  home_bonus: 20,
  /** % a mais com referência comercial boa. */
  reference_bonus: 10,
  /** % a menos com referência comercial ruim. */
  reference_penalty: 30,
  /** % do valor calculado que o cliente novo recebe. */
  new_customer_share: 50,
  /** Dias comprando e pagando em dia até deixar de ser cliente novo. */
  regular_days: 90,
  /** Teto da sugestão; nulo, sem teto. */
  max_limit: null as number | null,
};
export type LimitPolicy = typeof defaultLimitPolicy;

export function toLimitPolicy(value: Json | null | undefined): LimitPolicy {
  const source = value && typeof value === "object" && !Array.isArray(value) ? value : {};
  return Object.fromEntries(Object.entries(defaultLimitPolicy).map(([key, standard]) => [key, typeof source[key] === "number" ? source[key] : standard])) as LimitPolicy;
}

/** Atraso de poucos dias não mancha o histórico nem a referência. */
export const LATE_GRACE_DAYS = 5;

/** Como o cliente compra e paga, somado das vendas confirmadas. */
export type PaymentHistory = {
  /** Dias desde a primeira venda; nulo para quem nunca comprou. */
  days: number | null;
  /** Já pagou alguma parcela e, no último ano, nenhuma com mais de 5 dias de atraso. */
  paysOnTime: boolean;
  /** Maior venda a prazo já paga em dia. */
  bestPaidSale: number;
  lateTitles: number;
};
export const noHistory: PaymentHistory = { days: null, paysOnTime: false, bestPaidSale: 0, lateTitles: 0 };

export type LimitInput = {
  /** Nulo para empresa, que não tem dados de pessoa física. */
  personal: CustomerPersonal | null;
  references: CustomerReferences;
  credit: Pick<CustomerCredit, "annual_income" | "land_value" | "cattle_value">;
  history: PaymentHistory;
  policy: LimitPolicy;
};

export type LimitSuggestion = {
  /** Nulo quando não dá para sugerir; `reason` diz por quê. */
  amount: number | null;
  reason: string | null;
  /** A conta, linha a linha. */
  steps: { label: string; value: string }[];
  /** O que deixaria a sugestão melhor. */
  missing: string[];
};

const money = (text: string | undefined) => (text && parseMoney(text)) || 0;
const reais = (value: number) => `R$ ${formatMoneyInput(value)}`;
const percent = (value: number) => `${String(value).replace(".", ",")}%`;

export function suggestLimit({ personal, references, credit, history, policy }: LimitInput): LimitSuggestion {
  const steps: LimitSuggestion["steps"] = [];
  const missing: string[] = [];
  const step = (label: string, value: string) => steps.push({ label, value });

  // Renda comprovada no imposto de renda vale mais do que a informada.
  const proven = money(credit.annual_income) / 12;
  const own = proven || money(personal?.income);
  const spouse = personal && hasSpouse(personal) ? money(personal.spouse_income) : 0;
  const rent = personal?.housing === "alugada" ? money(personal.rent) : 0;
  const income = own + spouse;
  let amount = 0;
  if (own) step(proven ? "Renda por mês, do imposto de renda" : "Renda mensal", reais(own));
  if (spouse) step("Renda do cônjuge", `+ ${reais(spouse)}`);
  if (income) {
    if (rent) step("Aluguel", `− ${reais(rent)}`);
    amount = Math.max(0, income - rent) * policy.income_share / 100;
    step(`${percent(policy.income_share)} da renda que sobra`, reais(amount));
  }

  // O patrimônio da pessoa física pode já incluir a terra e o gado: vale o maior, sem somar duas vezes.
  const assets = Math.max(money(personal?.assets), money(credit.land_value) + money(credit.cattle_value));
  if (assets) {
    amount += assets * policy.asset_share / 100;
    step(`${percent(policy.asset_share)} do patrimônio de ${reais(assets)}`, `+ ${reais(assets * policy.asset_share / 100)}`);
  }

  const adjust = (label: string, share: number) => {
    if (!amount || !share) return;
    amount *= 1 + share / 100;
    step(`${label} (${share > 0 ? "+" : "−"}${percent(Math.abs(share))})`, reais(amount));
  };
  if (personal?.housing === "propria") adjust("Casa própria", policy.home_bonus);
  const commercial = references.commercial.filter((item) => item.name?.trim());
  const bad = commercial.some((item) => money(item.overdue_amount) > 0 || Number(item.average_delay || 0) > LATE_GRACE_DAYS);
  const good = commercial.some((item) => item.average_delay?.trim());
  if (bad) adjust("Referência comercial com atraso", -policy.reference_penalty);
  else if (good) adjust("Referência comercial em dia", policy.reference_bonus);

  const regular = history.days !== null && history.days >= policy.regular_days && history.paysOnTime;
  if (!regular && amount) {
    amount *= policy.new_customer_share / 100;
    step(`Cliente ainda sem ${policy.regular_days} dias pagando em dia: ${percent(policy.new_customer_share)} do valor`, reais(amount));
  }
  if (regular && history.bestPaidSale > amount) {
    amount = history.bestPaidSale;
    step("Maior venda a prazo já paga em dia", reais(amount));
  }
  if (policy.max_limit !== null && amount > policy.max_limit) {
    amount = policy.max_limit;
    step("Teto da regra", reais(amount));
  }

  if (!income) missing.push(personal ? "renda" : "renda anual comprovada");
  if (personal && !personal.housing) missing.push("tipo de moradia");
  if (personal?.housing === "alugada" && !rent) missing.push("valor do aluguel");
  if (!assets) missing.push("patrimônio, terra ou gado");
  if (!commercial.length) missing.push("referência comercial");

  if (history.lateTitles > 0) return { amount: null, reason: "Há parcela em atraso. A sugestão volta quando ela for paga.", steps, missing };
  if (!income && !assets && !(regular && history.bestPaidSale)) return { amount: null, reason: "Faltam dados para calcular: preencha pelo menos a renda ou o patrimônio.", steps, missing };
  // Múltiplos de R$ 50, para baixo; a folga evita perder centavos na conta com decimais.
  return { amount: Math.floor(amount / 50 + 1e-6) * 50, reason: null, steps, missing };
}

/** Limite definido há mais de 90 dias, ou sem data, precisa de nova análise. */
export function needsReview(credit: CustomerCredit, today: string): boolean {
  if (!credit.limit.trim()) return false;
  const review = nextReview(credit.reviewed_on);
  return review === null || review <= today;
}

/** Cada aprovação de limite: quem, quando, o valor, o que a conta sugeria e o motivo. */
export type LimitApproval = { at: string; by: string; limit: number | null; suggested: number | null; reason: string };

/** Da aprovação mais nova para a mais antiga. */
export function readLimitHistory(value: Json | null | undefined): LimitApproval[] {
  if (!Array.isArray(value)) return [];
  const number = (item: Json | undefined) => typeof item === "number" ? item : null;
  return value.flatMap((item) => item && typeof item === "object" && !Array.isArray(item)
    ? [{ at: String(item.at ?? ""), by: String(item.by ?? "") || "Sem autor", limit: number(item.limit), suggested: number(item.suggested), reason: String(item.reason ?? "") }] : []).reverse();
}
