import { beforeEach, expect, test, vi } from "vitest";
import { creditProblems, emptyCredit } from "../../src/domain/customers/credit";
import { defaultLimitPolicy, needsReview, noHistory, suggestLimit, type LimitInput } from "../../src/domain/customers/creditLimit";
import { emptyPersonal, type CustomerPersonal } from "../../src/domain/customers/personal";
import { toReferences } from "../../src/domain/customers/references";
import type { Row } from "../../src/demo/store/types";
import { installMemoryStorage } from "../demo/memoryStorage";

const DAY = "2026-12-14";
const regular = { days: 90, paysOnTime: true, bestPaidSale: 0, lateTitles: 0 };
const person = (change: Partial<CustomerPersonal>) => ({ ...emptyPersonal, ...change });
/** O exemplo combinado: R$ 6.000 + R$ 2.000 do cônjuge − R$ 1.000 de aluguel. */
const example = person({ income: "6.000,00", marital_status: "casado", spouse_name: "Cônjuge Exemplo", spouse_income: "2.000,00", housing: "alugada", rent: "1.000,00" });
const suggest = (change: Partial<LimitInput>) => suggestLimit({ personal: example, references: toReferences(null), credit: emptyCredit, history: noHistory, policy: defaultLimitPolicy, ...change });
const commercial = (item: object) => toReferences({ commercial: [{ id: "1", name: "Loja Exemplo", ...item }] });

beforeEach(() => { installMemoryStorage(); vi.resetModules(); });

test("o exemplo combinado: cliente novo R$ 1.050, depois de 90 dias em dia R$ 2.100", () => {
  expect(suggest({}).amount).toBe(1050);
  expect(suggest({}).steps.map((step) => step.value)).toEqual(["R$ 6.000,00", "+ R$ 2.000,00", "− R$ 1.000,00", "R$ 2.100,00", "R$ 1.050,00"]);
  expect(suggest({ history: regular }).amount).toBe(2100);
  expect(suggest({ history: { ...regular, days: 89 } }).amount).toBe(1050);
  expect(suggest({ history: { ...regular, paysOnTime: false } }).amount).toBe(1050);
});

test("casa própria, patrimônio e imposto de renda", () => {
  expect(suggest({ history: regular, personal: person({ income: "7.000", housing: "propria" }) }).amount).toBe(2500);
  expect(suggest({ history: regular, personal: person({ income: "7.000", housing: "cedida", assets: "100.000" }) }).amount).toBe(3100);
  // Terra e gado não somam com o patrimônio: vale o maior.
  expect(suggest({ history: regular, personal: person({ assets: "100.000" }), credit: { annual_income: "", land_value: "200.000", cattle_value: "50.000" } }).amount).toBe(2500);
  expect(suggest({ history: regular, personal: person({ income: "1.000" }), credit: { annual_income: "120.000", land_value: "", cattle_value: "" } }).amount).toBe(3000);
  // Empresa não tem pessoa física; cônjuge só conta para casado.
  expect(suggest({ history: regular, personal: null, credit: { annual_income: "120.000", land_value: "", cattle_value: "" } })).toMatchObject({ amount: 3000, missing: ["patrimônio, terra ou gado", "referência comercial"] });
  expect(suggest({ history: regular, personal: person({ income: "1.000", spouse_income: "9.000", marital_status: "solteiro" }) }).amount).toBe(300);
});

test("referências, histórico e teto", () => {
  expect(suggest({ history: regular, references: commercial({ average_delay: 2 }) }).amount).toBe(2300);
  expect(suggest({ history: regular, references: commercial({ average_delay: 30 }) }).amount).toBe(1450);
  expect(suggest({ history: regular, references: commercial({ overdue_amount: 10 }) }).amount).toBe(1450);
  expect(suggest({ history: regular, references: commercial({}) }).amount).toBe(2100);
  expect(suggest({ history: { ...regular, bestPaidSale: 8000 } }).amount).toBe(8000);
  expect(suggest({ history: { ...regular, days: 30, bestPaidSale: 8000 } }).amount).toBe(1050);
  expect(suggest({ history: { ...regular, bestPaidSale: 8000 }, policy: { ...defaultLimitPolicy, max_limit: 5000 } }).amount).toBe(5000);
});

test("sem dados ou com atraso não sugere, e diz por quê", () => {
  expect(suggest({ personal: emptyPersonal })).toMatchObject({ amount: null, missing: ["renda", "tipo de moradia", "patrimônio, terra ou gado", "referência comercial"] });
  expect(suggest({ personal: emptyPersonal }).reason).toContain("Faltam dados");
  expect(suggest({ history: { ...regular, lateTitles: 1 } })).toMatchObject({ amount: null, reason: expect.stringContaining("parcela em atraso") });
  expect(suggest({ personal: person({ income: "500", housing: "alugada", rent: "900" }) }).amount).toBe(0);
});

test("limite diferente do sugerido pede o motivo", () => {
  const fields = (limit: string, limit_reason = "", suggested: number | null = 1050) => creditProblems({ ...emptyCredit, limit, limit_reason }, null, DAY, suggested).map((item) => item.field);
  expect(fields("1.050,00")).toEqual([]);
  expect(fields("3.000")).toEqual(["limit_reason"]);
  expect(fields("3.000", "Família conhecida")).toEqual([]);
  expect(fields("3.000", "", null)).toEqual([]);
  expect(fields("")).toEqual([]);
  const saved = { ...emptyCredit, limit: "3.000,00" };
  expect(creditProblems({ ...saved, limit: "3000" }, saved, DAY, 1050)).toEqual([]);
});

test("reavaliação vence em 90 dias", () => {
  const credit = (reviewed_on: string, limit = "100") => ({ ...emptyCredit, limit, reviewed_on });
  expect(needsReview(credit("2026-09-15"), DAY)).toBe(true);
  expect(needsReview(credit("2026-09-16"), DAY)).toBe(false);
  expect(needsReview(credit(""), DAY)).toBe(true);
  expect(needsReview(credit("", ""), DAY)).toBe(false);
});

test("a aprovação fica registrada, e a regra pode ser alterada só pelo administrador", async () => {
  const { setToday } = await import("../../src/demo/store/ids");
  setToday(new Date(2026, 11, 14, 12));
  const { db } = await import("../../src/demo/store/db");
  const { createCustomer } = await import("../../src/demo/services/customerService");
  const service = await import("../../src/demo/services/customerCreditService");
  const { setDemoRole } = await import("../../src/demo/app/session");
  const { id } = await createCustomer({ legalName: "Cliente Limite", personal: example });
  expect(service.customerSuggestion(db.read(), id).amount).toBe(1050);

  await expect(service.saveCustomerCredit(id, { ...emptyCredit, limit: "3.000" })).rejects.toThrow("diferente do sugerido");
  await service.saveCustomerCredit(id, { ...emptyCredit, limit: "3.000", limit_reason: "Família conhecida", reviewed_on: "2026-09-01" });
  expect(service.customersToReview(db.read()).has(id)).toBe(true);
  const saved = service.readCustomerCredit(id);
  expect(saved.limit_reason).toBe("");
  await service.saveCustomerCredit(id, { ...saved, concept: "bom" });
  expect(service.limitHistory(db.read(), id)).toHaveLength(1);
  await service.saveCustomerCredit(id, { ...saved, reviewed_on: DAY });
  expect(service.customersToReview(db.read()).has(id)).toBe(false);
  expect(service.limitHistory(db.read(), id)).toMatchObject([{ limit: 3000, suggested: 1050, reason: "" }, { limit: 3000, suggested: 1050, reason: "Família conhecida" }]);

  await service.saveLimitPolicy({ ...defaultLimitPolicy, income_share: 20 });
  expect(service.customerSuggestion(db.read(), id).amount).toBe(700);
  setDemoRole("comercial");
  await expect(service.saveLimitPolicy(defaultLimitPolicy)).rejects.toThrow("não tem permissão");
});

test("o histórico de pagamento sai das vendas confirmadas", async () => {
  const { setToday } = await import("../../src/demo/store/ids");
  setToday(new Date(2026, 11, 14, 12));
  const { db } = await import("../../src/demo/store/db");
  const { createCustomer } = await import("../../src/demo/services/customerService");
  const { limitBasis } = await import("../../src/demo/services/customerCreditService");
  const { id } = await createCustomer({ legalName: "Cliente Histórico" });
  const add = (key: string, approved: string, term: string, total: number, paidAt: string | null) => db.write((tables) => {
    tables.quotes.push({ id: key, quote_number: 9100, status: "approved", customer_id: id, customer_name_snapshot: "Cliente Histórico", grand_total: total, payment_mode: null, approved_at: `${approved}T12:00:00.000Z`, created_at: `${approved}T12:00:00.000Z` } as Row<"quotes">);
    tables.quote_items.push({ id: `${key}-i`, quote_id: key, display_order: 0, payment_term_snapshot: term } as Row<"quote_items">);
    if (paidAt) (tables.erp.receipts ??= []).push({ key: `${key}:1`, paidAt, bank: null, amount: total, by: "Teste" });
  });
  const history = () => limitBasis(db.read(), id).history;
  expect(history()).toEqual(noHistory);
  add("h-avista", "2026-08-01", "À vista", 9000, "2026-08-01");
  expect(history()).toEqual({ days: 135, paysOnTime: true, bestPaidSale: 0, lateTitles: 0 });
  add("h-prazo", "2026-09-01", "30 dd", 4000, "2026-10-05");
  expect(history()).toMatchObject({ paysOnTime: true, bestPaidSale: 4000 });
  add("h-atrasada", "2026-09-01", "30 dd", 7000, "2026-10-20");
  expect(history()).toMatchObject({ paysOnTime: false, bestPaidSale: 4000, lateTitles: 0 });
  add("h-aberta", "2026-10-01", "30 dd", 500, null);
  expect(history().lateTitles).toBe(1);
});
