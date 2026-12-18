/**
 * Faixa de compra do cliente, calculada pelo sistema: média das vendas confirmadas
 * dos últimos 12 meses, abaixo de R$ 1.000 ou a partir de R$ 1.000.
 */
export const PURCHASE_BAND_LIMIT = 1000;
export const PURCHASE_BAND_DAYS = 365;

export type PurchaseBand = "below" | "above" | "none";

export const PURCHASE_BAND_LABEL: Record<PurchaseBand, string> = {
  below: "Abaixo de R$ 1.000",
  above: "R$ 1.000 ou mais",
  none: "Sem compras em 12 meses",
};

export type PurchaseSummary = {
  band: PurchaseBand;
  /** Vendas confirmadas nos últimos 12 meses. */
  count: number;
  total: number;
  /** Valor médio de cada venda (total da venda, com frete). */
  average: number;
};

type SaleRow = { customer_id: string | null; status: string; approved_at: string | null; grand_total: number | string | null };

const NONE: PurchaseSummary = { band: "none", count: 0, total: 0, average: 0 };
const cents = (value: number) => Math.round(value * 100) / 100;

/** Faixa de cada cliente que comprou nos últimos 12 meses; quem não está no mapa não comprou. */
export function purchaseSummaries(quotes: readonly SaleRow[], today: Date): Map<string, PurchaseSummary> {
  const end = today.getTime();
  const start = end - PURCHASE_BAND_DAYS * 86_400_000;
  const sums = new Map<string, { count: number; total: number }>();
  for (const quote of quotes) {
    if (quote.status !== "approved" || !quote.customer_id || !quote.approved_at) continue;
    const when = Date.parse(quote.approved_at);
    if (!(when >= start && when <= end)) continue;
    const value = Number(quote.grand_total);
    if (!Number.isFinite(value)) continue;
    const current = sums.get(quote.customer_id) ?? { count: 0, total: 0 };
    current.count += 1;
    current.total += value;
    sums.set(quote.customer_id, current);
  }
  const result = new Map<string, PurchaseSummary>();
  for (const [customerId, { count, total }] of sums) {
    const average = cents(total / count);
    result.set(customerId, { band: average < PURCHASE_BAND_LIMIT ? "below" : "above", count, total: cents(total), average });
  }
  return result;
}

export function purchaseSummary(quotes: readonly SaleRow[], customerId: string, today: Date): PurchaseSummary {
  return purchaseSummaries(quotes, today).get(customerId) ?? NONE;
}

export function purchaseBandOf(summaries: Map<string, PurchaseSummary>, customerId: string | null): PurchaseBand {
  return (customerId && summaries.get(customerId)?.band) || "none";
}
