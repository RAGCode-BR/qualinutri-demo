import { beforeEach, expect, test, vi } from "vitest";
import { PURCHASE_BAND_LABEL, purchaseSummaries, purchaseSummary } from "../../src/domain/customers/purchaseBand";
import { installMemoryStorage } from "../demo/memoryStorage";

const today = new Date(2026, 10, 13, 10);
const daysAgo = (days: number) => new Date(today.getTime() - days * 86_400_000).toISOString();
const sale = (customer: string, total: number, days = 10, status = "approved") =>
  ({ customer_id: customer, status, approved_at: status === "approved" ? daysAgo(days) : null, grand_total: total });

beforeEach(async () => { installMemoryStorage(); vi.resetModules(); (await import("../../src/demo/store/ids")).setToday(today); });

test("a faixa é a média das vendas confirmadas dos últimos 12 meses", () => {
  const quotes = [
    sale("a", 600), sale("a", 900),
    sale("b", 800), sale("b", 1200),
    sale("c", 999.99),
    sale("d", 5000, 400),
    sale("e", 5000, 10, "draft"), sale("e", 5000, 10, "cancelled"),
  ];
  expect(purchaseSummary(quotes, "a", today)).toEqual({ band: "below", count: 2, total: 1500, average: 750 });
  expect(purchaseSummary(quotes, "b", today)).toMatchObject({ band: "above", average: 1000 });
  expect(purchaseSummary(quotes, "c", today).band).toBe("below");
  // Venda de mais de 12 meses, rascunho e cancelada não contam.
  expect(purchaseSummary(quotes, "d", today)).toMatchObject({ band: "none", count: 0 });
  expect(purchaseSummary(quotes, "e", today).band).toBe("none");
  expect([...purchaseSummaries(quotes, today).keys()].sort()).toEqual(["a", "b", "c"]);
});

test("relatórios filtram pela faixa e a carteira mostra a faixa de cada cliente", async () => {
  const { db } = await import("../../src/demo/store/db");
  const core = await import("../../src/demo/reports/core");
  const { REPORT_BY_ID, filterOptions } = await import("../../src/demo/reports/catalog");
  const { SALES_REPORTS } = await import("../../src/demo/reports/sales");
  const byPeriod = SALES_REPORTS.find((report) => report.id === "vendas-periodo")!;
  const tables = db.read();
  const summaries = purchaseSummaries(tables.quotes, today);
  const bandOf = (id: string | null) => PURCHASE_BAND_LABEL[(id && summaries.get(id)?.band) || "none"];
  const filters = { ...core.defaultFilters(today), from: "2000-01-01" };

  expect(filterOptions(tables, "band", REPORT_BY_ID["carteira"]).map((option) => option.value)).toEqual(Object.values(PURCHASE_BAND_LABEL));

  const sold = byPeriod.run(tables, filters, today).table.rows;
  for (const label of [PURCHASE_BAND_LABEL.below, PURCHASE_BAND_LABEL.above]) {
    const rows = byPeriod.run(tables, { ...filters, band: label }, today).table.rows;
    const ids = rows.map((row) => tables.quotes.find((quote) => row._drill?.kind === "quote" && quote.id === row._drill.id)!.customer_id);
    expect(ids.every((id) => bandOf(id) === label)).toBe(true);
  }
  const split = [PURCHASE_BAND_LABEL.below, PURCHASE_BAND_LABEL.above, PURCHASE_BAND_LABEL.none]
    .reduce((total, label) => total + byPeriod.run(tables, { ...filters, band: label }, today).table.rows.length, 0);
  expect(split).toBe(sold.length);

  const portfolio = REPORT_BY_ID["carteira"].run(tables, filters, today);
  expect(portfolio.table.columns.map((column) => column.key)).toContain("faixa");
  for (const row of portfolio.table.rows) {
    const customer = tables.customers.find((item) => item.legal_name === row.cliente)!;
    expect(row.faixa).toBe(bandOf(customer.id));
  }
  const donut = portfolio.charts.find((chart) => chart.id === "bands");
  expect(donut && donut.kind === "donut" && donut.items.reduce((total, item) => total + item.value, 0)).toBe(tables.customers.filter((customer) => customer.active).length);
});
