import { CASH_ACCOUNTS } from "../erp/cash";
import { titleKey } from "../erp/finance";
import type { Receipt } from "../erp/types";
import { receivables, titleRef } from "../kpis/finance";
import { isoDate, today } from "../store/ids";
import type { DemoTables } from "../store/types";

export type CustomerPayment = {
  key: string;
  /** Dia em que o cliente pagou. */
  date: string;
  /** "#1141 · 1/2" ou a descrição da conta avulsa. */
  document: string;
  dueDate: string | null;
  daysLate: number;
  received: number;
  /** Valor da parcela, antes de juros, multa e desconto da baixa. */
  original: number;
  /** Pix, dinheiro, cheque…; null quando não há baixa registrada (vendas de exemplo). */
  method: string | null;
  /** Caixa ou banco onde o dinheiro entrou. */
  account: string | null;
  by: string | null;
  note: string;
  /** Cheque ou cartão: quantas parcelas já compensaram. */
  clearing: { cleared: number; total: number } | null;
  saleCancelled: boolean;
};

export type CustomerPayments = {
  payments: CustomerPayment[];
  total: number;
  late: number;
  /** Parcelas vencidas que foram descontadas no banco: quem recebe é o banco, sem baixa aqui. */
  discounted: number;
};

const sameName = (a: string | null | undefined, b: string) => Boolean(a) && a!.trim().toLocaleLowerCase("pt-BR") === b.trim().toLocaleLowerCase("pt-BR");
const daysAfter = (due: string, paid: string) => Math.max(0, Math.round((Date.parse(`${paid}T12:00:00Z`) - Date.parse(`${due}T12:00:00Z`)) / 86_400_000));

/** Quando, como e onde o cliente pagou, do mais novo ao mais antigo, a partir das baixas do Financeiro. */
export function customerPayments(tables: DemoTables, customerId: string): CustomerPayments {
  const todayKey = isoDate(today());
  const quotes = new Map(tables.quotes.filter((quote) => quote.customer_id === customerId).map((quote) => [quote.id, quote]));
  // A conta avulsa guarda só o nome: entra quando esse nome é de um cliente só.
  const ownsName = (name: string) => {
    const owners = tables.customers.filter((customer) => sameName(customer.legal_name, name) || sameName(customer.trade_name, name));
    return owners.length === 1 && owners[0].id === customerId;
  };
  const receipts = new Map((tables.erp.receipts ?? []).map((receipt) => [receipt.key, receipt]));
  const titles = receivables(tables, today()).filter((title) => quotes.has(title.quoteId) || (title.description !== undefined && ownsName(title.customer)));

  function fromReceipt(receipt: Receipt | undefined): Pick<CustomerPayment, "method" | "account" | "by" | "note" | "clearing"> {
    const settlement = receipt?.settlement;
    const pending = receipt?.pendingIds ?? [];
    return {
      method: settlement?.method ?? null,
      account: settlement?.cashAccount ? CASH_ACCOUNTS[settlement.cashAccount] : receipt?.bank ? tables.erp.banks.find((bank) => bank.id === receipt.bank)?.name ?? CASH_ACCOUNTS[receipt.bank] : null,
      by: receipt?.by || null,
      note: settlement?.note?.trim() ?? "",
      clearing: pending.length ? { total: pending.length, cleared: pending.filter((id) => tables.erp.cash?.pending.find((item) => item.id === id)?.clearedOn).length } : null,
    };
  }

  const payments = titles.flatMap((title): CustomerPayment[] => {
    if (!title.paidAt) return [];
    const receipt = receipts.get(titleKey(title));
    const date = title.paidAt.slice(0, 10);
    return [{ key: titleKey(title), date, document: titleRef(title), dueDate: title.dueDate, daysLate: daysAfter(title.dueDate, date), received: receipt?.amount ?? title.amount, original: title.amount, saleCancelled: false, ...fromReceipt(receipt) }];
  });

  // A venda cancelada sai das contas a receber, mas o que o cliente já tinha pago continua no histórico.
  const listed = new Set(titles.map(titleKey));
  for (const receipt of receipts.values()) {
    const split = receipt.key.lastIndexOf(":");
    const quote = quotes.get(receipt.key.slice(0, split));
    if (!quote || listed.has(receipt.key)) continue;
    const { interest = 0, fine = 0, discount = 0 } = receipt.settlement ?? {};
    payments.push({ key: receipt.key, date: receipt.paidAt.slice(0, 10), document: `#${quote.quote_number} · parcela ${receipt.key.slice(split + 1)}`, dueDate: null, daysLate: 0, received: receipt.amount,
      original: Math.round((receipt.amount - interest - fine + discount) * 100) / 100, saleCancelled: true, ...fromReceipt(receipt) });
  }

  payments.sort((a, b) => b.date.localeCompare(a.date) || b.document.localeCompare(a.document, "pt-BR", { numeric: true }));
  return {
    payments,
    total: Math.round(payments.reduce((sum, payment) => sum + payment.received, 0) * 100) / 100,
    late: payments.filter((payment) => payment.daysLate > 0).length,
    discounted: titles.filter((title) => !title.paidAt && title.anticipated && title.dueDate < todayKey).length,
  };
}
