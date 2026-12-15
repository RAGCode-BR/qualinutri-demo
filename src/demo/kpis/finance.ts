import { splitPaymentTerm } from "../../domain/payment/paymentTerm";
import type { DemoTables, Payable } from "../store/types";
import { addDays, isoDate, stableHash } from "../store/ids";

export type Installment = {
  quoteId: string;
  quoteNumber: number;
  customer: string;
  number: number;
  of: number;
  dueDate: string;
  amount: number;
  paidAt: string | null;
  /** Descontado no banco: a empresa já recebeu o valor. */
  anticipated: boolean;
  /** Só nas contas avulsas: o que está sendo cobrado. */
  description?: string;
};

/** Identificação curta do título: “#1141 · 1/2” ou a descrição da conta avulsa. */
export function titleRef(item: Pick<Installment, "quoteNumber" | "number" | "of" | "description">) {
  return item.description ?? `#${item.quoteNumber} · ${item.number}/${item.of}`;
}

function parseLocalDate(iso: string): Date {
  const date = new Date(iso);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12);
}

/** Dias de cada parcela conforme o prazo e a forma escolhida na venda. */
function termDays(label: string | null, mode: string | null): number[] {
  if (!label) return [0];
  const split = splitPaymentTerm(label);
  if (split) return mode === "single" ? [Number(split.singleDays)] : split.installments.map(Number);
  const days = label.match(/\d+/g)?.map(Number) ?? [];
  return days.length ? days : [0];
}

/** Parcelas de um valor: divisão igual em centavos; a última absorve o arredondamento. */
export function installmentsFor(label: string | null, mode: string | null, total: number, approvedAt: string): { dueDate: string; amount: number }[] {
  const base = parseLocalDate(approvedAt);
  const days = termDays(label, mode);
  const cents = Math.round(total * 100);
  const each = Math.floor(cents / days.length);
  return days.map((day, index) => ({
    dueDate: isoDate(addDays(base, day)),
    amount: (index === days.length - 1 ? cents - each * (days.length - 1) : each) / 100,
  }));
}

/** Nada mais a receber do cliente: teve baixa ou venceu já descontado no banco. */
export function isSettled(item: Installment, todayKey: string) {
  return Boolean(item.paidAt) || (item.anticipated && item.dueDate < todayKey);
}

/** Regra única de parcela em atraso, usada nas telas, nos alertas e no score. */
export function isLate(item: Installment, todayKey: string) {
  return item.dueDate < todayKey && !isSettled(item, todayKey);
}

/**
 * Contas a receber das vendas confirmadas. Uma parcela só conta como paga com baixa registrada;
 * a exceção são as vendas fictícias da demonstração (erp.simulatedSales), que simulam o pagamento.
 */
export function receivables(tables: DemoTables, today: Date): Installment[] {
  const todayKey = isoDate(today);
  const firstItem = new Map<string, string | null>();
  for (const item of tables.quote_items) {
    if (!firstItem.has(item.quote_id) || item.display_order === 0) firstItem.set(item.quote_id, item.payment_term_snapshot);
  }
  const receipts = new Map((tables.erp?.receipts ?? []).map((item) => [item.key, item.paidAt]));
  const anticipated = new Set((tables.erp?.anticipations ?? []).flatMap((batch) => batch.titles.map((title) => title.key)));
  const simulated = new Set(tables.erp?.simulatedSales ?? []);
  const list: Installment[] = [];
  for (const quote of tables.quotes) {
    if (quote.status !== "approved" || !quote.approved_at) continue;
    const parts = installmentsFor(firstItem.get(quote.id) ?? null, quote.payment_mode, quote.grand_total, quote.approved_at);
    parts.forEach((part, index) => {
      const key = `${quote.id}:${index + 1}`;
      const simulatedPayment = simulated.has(quote.id) && part.dueDate < todayKey && stableHash(`${quote.id}:${index}`) % 100 >= 8;
      list.push({
        quoteId: quote.id,
        quoteNumber: quote.quote_number,
        customer: quote.customer_name_snapshot ?? "Sem cliente",
        number: index + 1,
        of: parts.length,
        dueDate: part.dueDate,
        amount: part.amount,
        paidAt: receipts.get(key) ?? (simulatedPayment ? part.dueDate : null),
        anticipated: anticipated.has(key),
      });
    });
  }
  for (const extra of tables.erp?.extraReceivables ?? []) {
    list.push({ quoteId: `avulso:${extra.id}`, quoteNumber: 0, customer: extra.customer, number: 1, of: 1, dueDate: extra.dueDate, amount: extra.amount, paidAt: receipts.get(`avulso:${extra.id}:1`) ?? null, anticipated: anticipated.has(`avulso:${extra.id}:1`), description: extra.description });
  }
  return list.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
}

export function openPayables(tables: DemoTables): Payable[] {
  return tables.payables.filter((payable) => !payable.paidAt);
}
