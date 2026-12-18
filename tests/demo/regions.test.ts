import { beforeEach, expect, test, vi } from "vitest";
import { distinctRegions, regionLabel, regionOf } from "../../src/domain/customers/region";
import { installMemoryStorage } from "./memoryStorage";

const today = new Date(2026, 10, 13, 10);
beforeEach(async () => { installMemoryStorage(); vi.resetModules(); (await import("../../src/demo/store/ids")).setToday(today); });

/** Divide os clientes de exemplo em Norte e Sul; um fica sem região. */
async function withRegions() {
  const { db } = await import("../../src/demo/store/db");
  db.write((tables) => tables.customers.forEach((customer, index) => {
    customer.delivery_region = index === 0 ? null : index % 2 ? "  Norte " : "Sul";
  }));
  return db;
}

const regionById = (tables: { customers: Array<{ id: string; delivery_region: string | null }> }) =>
  new Map(tables.customers.map((customer) => [customer.id, regionLabel(customer.delivery_region)]));

test("região limpa espaços e cliente sem região aparece como 'Sem região'", () => {
  expect(regionOf("  Vale   do Arinos ")).toBe("Vale do Arinos");
  expect(regionOf("   ")).toBeNull();
  expect(regionLabel(null)).toBe("Sem região");
  expect(distinctRegions(["Norte", " Norte", null, "Sul", ""])).toEqual(["Norte", "Sem região", "Sul"]);
});

test("pedidos a enviar e cargas trazem a região do cliente", async () => {
  const db = await withRegions();
  const loads = await import("../../src/demo/services/loadService");
  const regions = regionById(db.read());
  const candidates = await loads.listLoadCandidates(null);
  expect(candidates.length).toBeGreaterThan(0);
  for (const row of candidates) expect(regionLabel(row.customer_region)).toBe(row.customer_id ? regions.get(row.customer_id) : "Sem região");

  const list = await loads.listLoads("all");
  const item = list.flatMap((load) => load.load_items).find((row) => row.quotes?.customers);
  expect(item).toBeTruthy();
  const quote = db.read().quotes.find((row) => row.id === item!.quote_id)!;
  expect(regionLabel(item!.quotes!.customers!.delivery_region)).toBe(regions.get(quote.customer_id!));

  const detail = await loads.getLoad(list.find((load) => load.load_items.length)!.id);
  for (const row of detail.items) if (row.quotes?.customer_id) expect(regionLabel(row.quotes.customers?.region)).toBe(regions.get(row.quotes.customer_id));
});

test("vendas por região somam o mesmo faturamento do período e o filtro restringe à região", async () => {
  const db = await withRegions();
  const core = await import("../../src/demo/reports/core");
  const { REPORT_BY_ID } = await import("../../src/demo/reports/catalog");
  const { SALES_REPORTS } = await import("../../src/demo/reports/sales");
  const tables = db.read();
  const filters = { ...core.defaultFilters(today), from: "2000-01-01" };
  const period = SALES_REPORTS.find((report) => report.id === "vendas-periodo")!.run(tables, filters, today);
  const byRegion = REPORT_BY_ID["vendas-regiao"].run(tables, filters, today);
  const revenue = period.kpis.find((kpi) => kpi.id === "revenue")!.value;
  expect(byRegion.table.rows.reduce((total, row) => total + Number(row.faturamento), 0)).toBeCloseTo(revenue, 1);
  expect(byRegion.table.rows.map((row) => row.regiao)).toEqual(expect.arrayContaining(["Norte", "Sul"]));

  const north = REPORT_BY_ID["vendas-regiao"].run(tables, { ...filters, region: "Norte" }, today);
  expect(north.table.rows.map((row) => row.regiao)).toEqual(["Norte"]);
  const regions = regionById(tables);
  const abc = REPORT_BY_ID["vendas-cliente"].run(tables, { ...filters, region: "Sul" }, today);
  expect(abc.table.rows.length).toBeGreaterThan(0);
  expect(abc.table.rows.every((row) => row.regiao === "Sul")).toBe(true);
  const portfolio = REPORT_BY_ID["carteira"].run(tables, { ...filters, region: "Norte" }, today);
  expect(portfolio.table.rows.every((row) => row.regiao === "Norte")).toBe(true);
  expect([...regions.values()]).toContain("Sem região");
});

test("relatório de cargas filtra pela região das entregas", async () => {
  const db = await withRegions();
  const core = await import("../../src/demo/reports/core");
  const { REPORT_BY_ID, filterOptions } = await import("../../src/demo/reports/catalog");
  const tables = db.read();
  const filters = { ...core.defaultFilters(today), from: "2000-01-01", to: "2100-01-01" };
  const all = REPORT_BY_ID["cargas"].run(tables, filters, today);
  const south = REPORT_BY_ID["cargas"].run(tables, { ...filters, region: "Sul" }, today);
  expect(all.table.rows.length).toBeGreaterThan(0);
  expect(south.table.rows.length).toBeGreaterThan(0);
  expect(south.table.rows.length).toBeLessThanOrEqual(all.table.rows.length);
  expect(south.table.rows.every((row) => String(row.regioes).split(", ").includes("Sul"))).toBe(true);
  expect(filterOptions(tables, "region", REPORT_BY_ID["cargas"]).map((option) => option.value)).toEqual(["Norte", "Sem região", "Sul"]);
});
