import { availableCredit, creditBlocks, creditProblems, creditTerms, limitChanged, toCredit, type CustomerCredit } from "../../domain/customers/credit";
import { LATE_GRACE_DAYS, needsReview, noHistory, readLimitHistory, suggestLimit, toLimitPolicy, type LimitPolicy, type LimitSuggestion, type PaymentHistory } from "../../domain/customers/creditLimit";
import { toPersonal } from "../../domain/customers/personal";
import { toReferences } from "../../domain/customers/references";
import { parseMoney } from "../../domain/money/brazilianMoney";
import { getDemoViewer, viewerName } from "../app/session";
import { cloudClient, refreshAfterSave } from "../cloud/registrations";
import { customerScore } from "../erp/finance";
import { installmentsFor, receivables, type Installment } from "../kpis/finance";
import { db, simulateLatency } from "../store/db";
import { isoDate, today } from "../store/ids";
import { cloudWorkspaceEnabled } from "../store/mode";
import type { DemoTables, Row } from "../store/types";
import { nowIso, requirePermission } from "./common";
import { CustomerServiceError } from "./customerService";

type CreditRow = Row<"customer_credit">;

const rowOf = (tables: DemoTables, customerId: string) => tables.customer_credit?.find((row) => row.customer_id === customerId);

/** Linha de crédito do cliente, criada na primeira vez que algo é gravado nela. */
function ensureRow(tables: DemoTables, customerId: string): CreditRow {
  let row = rowOf(tables, customerId);
  if (!row) {
    row = { customer_id: customerId, terms: {}, release_open: false, released_at: null, released_by: null, release_quote_number: null, limit_history: [], limit_entry: null, created_at: nowIso(), updated_at: nowIso(), updated_by: null };
    (tables.customer_credit ??= []).push(row);
  }
  return row;
}

/** Modo nuvem: grava a linha de crédito; autor, data e histórico de aprovações são do banco. */
async function saveInCloud(customerId: string, change: { terms?: ReturnType<typeof creditTerms>; limit_entry?: { suggested: number | null; reason: string }; release_open?: boolean }) {
  const { error } = await cloudClient().from("customer_credit").upsert({ customer_id: customerId, ...change }, { onConflict: "customer_id" });
  if (error) throw new CustomerServiceError("Não foi possível gravar o crédito do cliente.");
  await refreshAfterSave();
}

/** Dados da aba "Confidencial", só para quem pode definir o crédito. */
export function readCustomerCredit(customerId: string): CustomerCredit {
  requirePermission("customers.creditLimit", CustomerServiceError);
  return toCredit(rowOf(db.read(), customerId)?.terms);
}

export async function saveCustomerCredit(customerId: string, credit: CustomerCredit): Promise<void> {
  requirePermission("customers.creditLimit", CustomerServiceError);
  const previous = readCustomerCredit(customerId);
  const suggested = customerSuggestion(db.read(), customerId, credit).amount;
  const [problem] = creditProblems(credit, previous, isoDate(today()), suggested);
  if (problem) throw new CustomerServiceError(problem.message);
  if (credit.guarantor_id === customerId) throw new CustomerServiceError("O cliente não pode ser avalista dele mesmo.");
  await simulateLatency(null);
  const terms = creditTerms(credit);
  // Aba em branco num cliente sem crédito definido: nada a gravar.
  if (!Object.keys(terms).length && !rowOf(db.read(), customerId)) return;
  if (cloudWorkspaceEnabled) return saveInCloud(customerId, { terms, limit_entry: { suggested, reason: credit.limit_reason.trim() } });
  // Reavaliar sem mudar o valor também é uma aprovação.
  const approved = limitChanged(credit, previous) || (credit.limit.trim() && credit.reviewed_on !== previous.reviewed_on);
  db.write((tables) => {
    const row = ensureRow(tables, customerId);
    Object.assign(row, { terms, updated_at: nowIso(), updated_by: getDemoViewer().id });
    // O que o gatilho customer_credit_log_limit faz no banco.
    if (approved) row.limit_history = [...(Array.isArray(row.limit_history) ? row.limit_history : []),
      { at: nowIso(), by_id: getDemoViewer().id, by: viewerName(), limit: parseMoney(credit.limit), suggested, reason: credit.limit_reason.trim() }];
  });
}

const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000);

/** Como o cliente comprou e pagou até hoje. */
function paymentHistory(tables: DemoTables, customerId: string): PaymentHistory {
  const date = isoDate(today());
  const sales = new Map(tables.quotes.filter((quote) => quote.customer_id === customerId && quote.status === "approved" && quote.approved_at)
    .map((quote) => [quote.id, { soldOn: isoDate(new Date(quote.approved_at!)), titles: [] as Installment[] }]));
  if (!sales.size) return noHistory;
  for (const title of receivables(tables, today())) sales.get(title.quoteId)?.titles.push(title);
  const onTime = (title: Installment) => title.paidAt !== null && daysBetween(title.dueDate, title.paidAt.slice(0, 10)) <= LATE_GRACE_DAYS;
  const all = [...sales.values()];
  const paid = all.flatMap((sale) => sale.titles).filter((title) => title.paidAt);
  return {
    days: Math.max(...all.map((sale) => daysBetween(sale.soldOn, date))),
    paysOnTime: paid.length > 0 && paid.filter((title) => daysBetween(title.paidAt!.slice(0, 10), date) <= 365).every(onTime),
    bestPaidSale: all.filter((sale) => sale.titles.some((title) => title.dueDate > sale.soldOn) && sale.titles.every(onTime))
      .reduce((best, sale) => Math.max(best, Math.round(sale.titles.reduce((sum, title) => sum + title.amount, 0) * 100) / 100), 0),
    lateTitles: customerScore(tables, customerId, today()).lateTitles,
  };
}

export const limitPolicy = (tables: DemoTables): LimitPolicy => toLimitPolicy(tables.credit_policy?.rules);

/** Parte da conta que não depende do que está sendo digitado no cadastro. */
export function limitBasis(tables: DemoTables, customerId?: string): { history: PaymentHistory; policy: LimitPolicy } {
  return { history: customerId ? paymentHistory(tables, customerId) : noHistory, policy: limitPolicy(tables) };
}

/** Limite sugerido com o cadastro gravado. */
export function customerSuggestion(tables: DemoTables, customerId: string, credit = toCredit(rowOf(tables, customerId)?.terms)): LimitSuggestion {
  const customer = tables.customers.find((item) => item.id === customerId);
  return suggestLimit({
    personal: customer?.person_type === "juridica" ? null : toPersonal(customer?.personal_details),
    references: toReferences(customer?.customer_references), credit, ...limitBasis(tables, customerId),
  });
}

/** Clientes com limite definido há mais de 90 dias, ou sem data de análise. */
export function customersToReview(tables: DemoTables): Set<string> {
  const date = isoDate(today());
  return new Set((tables.customer_credit ?? []).filter((row) => needsReview(toCredit(row.terms), date)).map((row) => row.customer_id));
}

export const limitHistory = (tables: DemoTables, customerId: string) => readLimitHistory(rowOf(tables, customerId)?.limit_history);

export async function saveLimitPolicy(policy: LimitPolicy): Promise<void> {
  requirePermission("customers.creditLimit", CustomerServiceError);
  if (cloudWorkspaceEnabled) {
    const { error } = await cloudClient().from("credit_policy").update({ rules: { ...policy } }).eq("id", true);
    if (error) throw new CustomerServiceError("Não foi possível gravar a regra do limite.");
    return refreshAfterSave();
  }
  await simulateLatency(null);
  db.write((tables) => { tables.credit_policy = { id: true, rules: { ...policy }, updated_at: nowIso(), updated_by: getDemoViewer().id }; });
}

export type SaleRelease = { open: boolean; at: string | null; by: string | null; quoteNumber: number | null };

export function saleRelease(tables: DemoTables, customerId: string): SaleRelease {
  const row = rowOf(tables, customerId);
  const user = tables.profiles.find((profile) => profile.id === row?.released_by);
  return { open: row?.release_open ?? false, at: row?.released_at ?? null, by: user ? user.displayName || user.login : null, quoteNumber: row?.release_quote_number ?? null };
}

/** Abre a liberação de uma venda em nome do administrador (logado ou que digitou a senha). */
export function openCreditRelease(tables: DemoTables, customerId: string, adminId: string) {
  Object.assign(ensureRow(tables, customerId), { release_open: true, released_at: nowIso(), released_by: adminId, release_quote_number: null });
}

/** Libera a próxima venda bloqueada do cliente, uma só, registrando quem liberou e quando. */
export async function releaseNextSale(customerId: string): Promise<void> {
  requirePermission("sales.release", CustomerServiceError);
  if (cloudWorkspaceEnabled) return saveInCloud(customerId, { release_open: true });
  await simulateLatency(null);
  db.write((tables) => openCreditRelease(tables, customerId, getDemoViewer().id));
}

/** Crédito de uma venda já gravada, para quem vai confirmá-la. */
export function quoteCredit(tables: DemoTables, quoteId: string): { customerId: string; blocks: string[]; released: boolean } | null {
  const quote = tables.quotes.find((item) => item.id === quoteId);
  if (!quote?.customer_id) return null;
  const items = tables.quote_items.filter((item) => item.quote_id === quoteId);
  const first = items.find((item) => item.display_order === 0) ?? items[0];
  const result = checkSaleCredit(tables, { customerId: quote.customer_id, term: first?.payment_term_snapshot ?? null, mode: quote.payment_mode, total: Number(quote.grand_total) });
  return { customerId: quote.customer_id, ...result };
}

export async function cancelRelease(customerId: string): Promise<void> {
  requirePermission("sales.release", CustomerServiceError);
  if (cloudWorkspaceEnabled) return saveInCloud(customerId, { release_open: false });
  await simulateLatency(null);
  db.write((tables) => { ensureRow(tables, customerId).release_open = false; });
}

export type SaleToCheck = { customerId: string; term: string | null; mode: string | null; total: number };

/** Situação da venda diante do crédito do cliente, para avisar o vendedor e para recusar a confirmação. */
export function checkSaleCredit(tables: DemoTables, sale: SaleToCheck): { blocks: string[]; released: boolean } {
  const date = isoDate(today());
  // O prazo ainda não escolhido conta como venda a prazo.
  const cash = sale.term !== null && installmentsFor(sale.term, sale.mode, sale.total, `${date}T12:00:00`).every((part) => part.dueDate <= date);
  const row = rowOf(tables, sale.customerId);
  return { blocks: creditBlocks(toCredit(row?.terms), customerScore(tables, sale.customerId, today()), { cash, total: sale.total }), released: row?.release_open ?? false };
}

/** A liberação vale para uma venda: usada, fecha e guarda o número dela. */
export function consumeRelease(tables: DemoTables, customerId: string, quoteNumber: number) {
  Object.assign(ensureRow(tables, customerId), { release_open: false, release_quote_number: quoteNumber });
}

export type CustomerMovement = { date: string; document: string; amount: number };

/** Posição do cliente: o que deve, quanto resta do limite e o último movimento. */
export function customerPosition(tables: DemoTables, customerId: string) {
  const position = customerScore(tables, customerId, today());
  const credit = toCredit(rowOf(tables, customerId)?.terms);
  const sales = tables.quotes.filter((quote) => quote.customer_id === customerId && quote.status === "approved" && quote.approved_at)
    .map((quote): CustomerMovement => ({ date: isoDate(new Date(quote.approved_at!)), document: `Venda #${quote.quote_number}`, amount: Number(quote.grand_total) }));
  const ids = new Set(tables.quotes.filter((quote) => quote.customer_id === customerId).map((quote) => quote.id));
  const payments = receivables(tables, today()).filter((item) => item.paidAt && ids.has(item.quoteId))
    .map((item): CustomerMovement => ({ date: item.paidAt!.slice(0, 10), document: `Recebimento #${item.quoteNumber} · ${item.number}/${item.of}`, amount: item.amount }));
  const latest = (list: CustomerMovement[]) => list.reduce<CustomerMovement | null>((last, item) => !last || item.date >= last.date ? item : last, null);
  return { ...position, credit, available: availableCredit(credit, position), lastSale: latest(sales), lastMovement: latest([...sales, ...payments]) };
}
