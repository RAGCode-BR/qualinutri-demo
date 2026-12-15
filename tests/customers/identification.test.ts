import { beforeEach, expect, test, vi } from "vitest";
import { formatProblems, identificationColumns, nextCustomerCode, requiredProblems, toIdentification, type CustomerIdentification } from "../../src/domain/customers/identification";
import { customerPendencies } from "../../src/domain/customers/pendencies";
import { installMemoryStorage } from "../demo/memoryStorage";

const day = "2026-12-14";
const producer: CustomerIdentification = { ...toIdentification(undefined, day), personType: "fisica", ieIndicator: "contribuinte", stateRegistration: "13.456.789-0", rg: "1234567", whatsapp: "66999123456" };
const basics = { document: "529.982.247-25", email: "a@b.com" };

beforeEach(() => { installMemoryStorage(); vi.resetModules(); });

test("produtor rural novo exige CPF, RG, WhatsApp, e-mail e inscrição estadual", () => {
  expect(requiredProblems(producer, basics)).toEqual([]);
  expect(formatProblems(producer, null, day)).toEqual([]);
  expect(requiredProblems({ ...producer, rg: "", whatsapp: "" }, {}).map((item) => item.field)).toEqual(["document", "rg", "whatsapp", "email"]);
  expect(formatProblems({ ...producer, stateRegistration: "" }, null, day)[0].field).toBe("stateRegistration");
  expect(requiredProblems({ ...producer, ieIndicator: "nao_contribuinte", rg: "", whatsapp: "" }, {})).toEqual([]);
});

test("dado antigo fora do padrão só é conferido quando muda", () => {
  const old = { ...producer, phoneSecondary: "9.9968-3741", stateRegistration: "123" };
  expect(formatProblems(old, old, day)).toEqual([]);
  expect(formatProblems({ ...old, phoneSecondary: "9.9968-3742" }, old, day).map((item) => item.field)).toEqual(["phoneSecondary"]);
  expect(formatProblems({ ...producer, rgIssuedOn: "2027-01-01" }, null, day)[0].field).toBe("rgIssuedOn");
  expect(formatProblems({ ...producer, contacts: [{ name: "", role: "filho", phone: "" }] }, null, day)[0].field).toBe("contacts");
});

test("quem não é contribuinte não guarda inscrição estadual; telefones ganham pontuação", () => {
  expect(identificationColumns(producer)).toMatchObject({ state_registration: "13.456.789-0", whatsapp: "(66) 99912-3456" });
  expect(identificationColumns({ ...producer, ieIndicator: "isento" }).state_registration).toBeNull();
});

test("código segue a sequência do TGA e ignora fornecedores", () => {
  expect(nextCustomerCode([])).toBe("C00001");
  expect(nextCustomerCode(["C06525", "F99999", null, "C00010"])).toBe("C06526");
});

test("pendências do produtor rural incluem RG, inscrição estadual e WhatsApp", () => {
  expect(customerPendencies({ document: "529.982.247-25", phone: "(66) 99912-3456", email: "a@b.com", person_type: "fisica", ie_indicator: "contribuinte" })).toEqual(["inscrição estadual", "RG", "WhatsApp"]);
});

test("cadastro completo: grava, gera código, reabre igual, inativa e reativa", async () => {
  const service = await import("../../src/demo/services/customerService");
  const identification = { ...producer, contacts: [{ name: "Filho", role: "filho", phone: "66999680000" }], deliveryRegion: "Vale do Arinos", legendColor: "verde", legendLabel: "Preferencial" };
  const input = { legalName: "Produtor Teste", tradeName: "Sítio Teste", ...basics, identification };
  await expect(service.createCustomer({ ...input, email: "" })).rejects.toThrow("produtor rural");
  const created = await service.createCustomer(input);
  expect(created.code).toMatch(/^C\d{5}$/);
  const saved = await service.getCustomer(created.id);
  expect(toIdentification(saved, day)).toMatchObject({ rg: "1234567", whatsapp: "(66) 99912-3456", contacts: [{ name: "Filho", role: "filho", phone: "(66) 99968-0000" }], legendLabel: "Preferencial" });
  expect((await service.listCustomerSuggestions()).regions).toContain("Vale do Arinos");

  await service.updateCustomer(created.id, { ...input, identification: { ...identification, active: false } }, created);
  expect((await service.listCustomers()).some((row) => row.id === created.id)).toBe(false);
  // Com o primeiro inativo, o mesmo CPF pode ser usado; aí o antigo não volta a ficar ativo.
  const other = await service.createCustomer({ ...input, legalName: "Outro Produtor" });
  expect(Number(other.code!.slice(1))).toBe(Number(created.code!.slice(1)) + 1);
  await expect(service.updateCustomer(created.id, input, created)).rejects.toThrow("Já existe um cliente ativo");
  const { db } = await import("../../src/demo/store/db");
  const { customerIe } = await import("../../src/demo/erp/ie");
  expect(customerIe(db.read(), other.id)).toEqual({ ie: "13.456.789-0", status: "não consultada" });
});
