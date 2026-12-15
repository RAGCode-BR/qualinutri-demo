import { beforeEach, expect, test, vi } from "vitest";
import { emptyPersonal, personalColumns, personalProblems, toPersonal, type CustomerPersonal } from "../../src/domain/customers/personal";
import { parseMoney } from "../../src/domain/money/brazilianMoney";
import { installMemoryStorage } from "../demo/memoryStorage";

const day = "2026-12-14";
const married: CustomerPersonal = { ...emptyPersonal, marital_status: "casado", income: "3.000,00", spouse_name: "Cônjuge Teste", spouse_cpf: "52998224725", spouse_income: "1500" };
const fields = (personal: CustomerPersonal, previous: CustomerPersonal | null = null) => personalProblems(personal, previous, day).map((item) => item.field);

beforeEach(() => { installMemoryStorage(); vi.resetModules(); });

test("lê valores em reais como a pessoa digita e recusa o que é ambíguo", () => {
  expect(["3000", "3.000", "3.000,5", "R$ 3.000,50", "0"].map(parseMoney)).toEqual([3000, 3000, 3000.5, 3000.5, 0]);
  expect(["", "abc", "3000.50", "-10", "3.00,00"].map(parseMoney)).toEqual([null, null, null, null, null]);
});

test("nada é obrigatório, mas o que foi preenchido é conferido", () => {
  expect(fields(emptyPersonal)).toEqual([]);
  expect(fields(married)).toEqual([]);
  expect(fields({ ...emptyPersonal, birth_date: "2027-01-01", employer_phone: "123", income: "muito" })).toEqual(["birth_date", "employer_phone", "income"]);
  expect(fields({ ...married, spouse_name: "", spouse_cpf: "111.111.111-11" })).toEqual(["spouse_cpf", "spouse_name"]);
  const old = { ...emptyPersonal, employer_phone: "8123-3842" };
  expect(fields(old, old)).toEqual([]);
});

test("cônjuge só fica com casado ou união estável; aluguel, só com moradia alugada", () => {
  expect(personalColumns(emptyPersonal).personal_details).toBeNull();
  expect(personalColumns(married).personal_details).toMatchObject({ income: 3000, spouse_cpf: "529.982.247-25", spouse_income: 1500 });
  expect(personalColumns({ ...married, marital_status: "divorciado" }).personal_details).toMatchObject({ income: 3000, spouse_name: null, spouse_cpf: null });
  expect(personalColumns({ ...married, housing: "propria", rent: "800" }).personal_details).toMatchObject({ rent: null });
  expect(personalColumns({ ...married, housing: "alugada", rent: "800" }).personal_details).toMatchObject({ rent: 800 });
  expect(fields({ ...emptyPersonal, marital_status: "solteiro", spouse_cpf: "1", rent: "x" })).toEqual([]);
});

test("grava e reabre igual; salvar sem a aba não apaga", async () => {
  const service = await import("../../src/demo/services/customerService");
  const created = await service.createCustomer({ legalName: "Pessoa Teste", personal: married });
  expect(toPersonal((await service.getCustomer(created.id)).personal_details)).toMatchObject({ income: "3.000,00", spouse_income: "1.500,00", spouse_name: "Cônjuge Teste" });
  const updated = await service.updateCustomer(created.id, { legalName: "Pessoa Teste 2" }, created);
  expect(toPersonal(updated.personal_details).spouse_name).toBe("Cônjuge Teste");
  await expect(service.updateCustomer(created.id, { legalName: "X", personal: { ...married, spouse_name: "" } }, created)).rejects.toThrow("nome do cônjuge");
  expect(toPersonal(undefined)).toEqual(emptyPersonal);
});
