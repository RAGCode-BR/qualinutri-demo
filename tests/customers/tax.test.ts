import { beforeEach, expect, test, vi } from "vitest";
import { emptyTax, parsePercent, taxColumns, taxProblems, toTax, type CustomerTax } from "../../src/domain/customers/tax";
import { formatCnae, loadCnae } from "../../src/domain/tax/cnae";
import { installMemoryStorage } from "../demo/memoryStorage";

const fields = (change: Partial<CustomerTax>, previous: CustomerTax | null = null) => taxProblems({ ...emptyTax, ...change }, previous).map((item) => item.field);

beforeEach(() => { installMemoryStorage(); vi.resetModules(); });

test("percentual aceita vírgula e recusa o que é ambíguo", () => {
  expect(["35", "35,5", "35,50%", "0"].map(parsePercent)).toEqual([35, 35.5, 35.5, 0]);
  expect(["", "35.5", "-1", "abc", "1000"].map(parsePercent)).toEqual([null, null, null, null, null]);
});

test("nada é obrigatório, mas o preenchido é conferido", () => {
  expect(fields({})).toEqual([]);
  expect(fields({ cnae: "123", average_tax_load: "101", fiscal_email: "sem-arroba", suframa: "12", rntrc: "1", cfps: "99999" })).toEqual(["cnae", "average_tax_load", "fiscal_email", "suframa", "rntrc", "cfps"]);
  expect(fields({ mva_margin: "140,25", suframa: "123456789", rntrc: "12345678", cfps: "9201" })).toEqual([]);
  expect(fields({ suframa: "12" }, { ...emptyTax, suframa: "12" })).toEqual([]);
});

test("motivo SUFRAMA exige a inscrição, porque a nota seria rejeitada", () => {
  expect(fields({ icms_relief_reason: "7" })).toEqual(["suframa"]);
  expect(fields({ icms_relief_reason: "7", suframa: "12345678" })).toEqual([]);
  expect(fields({ icms_relief_reason: "3" })).toEqual([]);
});

test("grava tipos certos e só guarda o responsável quando há retenção", async () => {
  expect(taxColumns(emptyTax).tax_details).toBeNull();
  const tax = { ...emptyTax, cnae: "0151201", cnae_description: "X", mva_margin: "35,5", simples: "nao", iss_withholding: "2", iss_withholding_agent: "1" };
  const service = await import("../../src/demo/services/customerService");
  const created = await service.createCustomer({ legalName: "Cliente Tributação", tax });
  expect(created.tax_details).toMatchObject({ cnae: "0151201", mva_margin: 35.5, simples: false, xml_download: null, iss_withholding_agent: null });
  const updated = await service.updateCustomer(created.id, { legalName: "Cliente Tributação 2" }, created);
  expect(toTax(updated.tax_details)).toMatchObject({ mva_margin: "35,5", simples: "nao", xml_download: "" });
});

test("lista do IBGE tem todas as atividades com 7 números", async () => {
  const list = await loadCnae();
  expect(list).toHaveLength(1332);
  expect(list.find(([code]) => code === "0151201")?.[1]).toBe("CRIAÇÃO DE BOVINOS PARA CORTE");
  expect(formatCnae("0151201")).toBe("0151-2/01");
});
