import { beforeEach, expect, test, vi } from "vitest";
import { addressColumns, addressProblems, deliveryPlace, emptyAddress, mapUrl, splitCoordinates, streetLine, toAddresses, type CustomerAddresses, type DeliveryAddress } from "../../src/domain/customers/addresses";
import { customerPendencies } from "../../src/domain/customers/pendencies";
import { findMunicipality, loadMunicipalities } from "../../src/domain/address/municipalities";
import { installMemoryStorage } from "../demo/memoryStorage";

const juara = { ...emptyAddress, street: "Estrada Modelo, km 12", number: "SN", district: "Zona rural", state: "MT", city: "Juara", city_code: "5105101", postal_code: "78575-000" };
const delivery = (change: Partial<DeliveryAddress>): DeliveryAddress => ({ ...juara, id: "a", name: "", state_registration: "", invoice_name: "", is_default: false, ...change });
const base: CustomerAddresses = { main: juara, billingSameAsMain: true, billing: emptyAddress, deliveries: [] };

beforeEach(() => { installMemoryStorage(); vi.resetModules(); });

test("cliente de antes da aba abre com cobrança igual ao principal e sem entregas", () => {
  const old = toAddresses({ address: { street: "Rua A", city: "Juara", state: "MT" } });
  expect(old).toMatchObject({ billingSameAsMain: true, deliveries: [], main: { street: "Rua A", number: "", city: "Juara" } });
  expect(toAddresses(undefined).main).toEqual(emptyAddress);
  expect(addressColumns(toAddresses(undefined))).toEqual({ address: null, billing_address: null, delivery_addresses: [] });
});

test("cobrança diferente e entrega exigem rua e cidade", () => {
  expect(addressProblems(base, null)).toEqual([]);
  expect(addressProblems({ ...base, billingSameAsMain: false }, null).map((item) => `${item.scope}.${item.field}`)).toEqual(["billing.street", "billing.city"]);
  expect(addressProblems({ ...base, deliveries: [delivery({ street: "", phone: "8123-3842", state_registration: "12" })] }, null).map((item) => item.field)).toEqual(["phone", "street", "state_registration"]);
});

test("cadastro novo exige o endereço principal completo; no antigo é só aviso", () => {
  const empty = { ...base, main: emptyAddress };
  expect(addressProblems(empty, null).map((item) => item.field)).toEqual(["postal_code", "street", "number", "district", "city"]);
  expect(addressProblems(empty, empty)).toEqual([]);
  const contact = { document: "529.982.247-25", phone: "(66) 99912-3456", email: "a@b.com" };
  expect(customerPendencies({ ...contact, street: null, city: "Juara" })).toEqual(["endereço"]);
  expect(customerPendencies({ ...contact, street: "Rua A", city: "Juara" })).toEqual([]);
});

test("CEP antigo fora do padrão só é conferido quando muda; coordenadas são conferidas", () => {
  const old = { ...base, main: { ...juara, postal_code: "78575" } };
  expect(addressProblems(old, old)).toEqual([]);
  expect(addressProblems(old, base)[0].field).toBe("postal_code");
  expect(addressProblems({ ...base, main: { ...juara, latitude: "-11,25", longitude: "" } }, null).map((item) => item.field)).toEqual(["longitude"]);
  expect(splitCoordinates("-11.2548, -57.5067")).toEqual({ latitude: "-11.2548", longitude: "-57.5067" });
  expect(splitCoordinates("-11.2548")).toBeNull();
  expect(mapUrl({ latitude: "-11,25", longitude: "-57.5" })).toContain("query=-11.25,-57.5");
});

test("a entrega vai para a padrão; sem nenhuma, para o endereço principal", () => {
  expect(deliveryPlace(addressColumns(base))).toMatchObject({ street: "Estrada Modelo, km 12", name: "" });
  const two = addressColumns({ ...base, deliveries: [delivery({ name: "Sítio 1" }), delivery({ id: "b", name: "Sítio 2", is_default: true })] });
  expect(deliveryPlace(two).name).toBe("Sítio 2");
  expect(streetLine(juara)).toBe("Estrada Modelo, km 12, SN");
  expect((addressColumns({ ...base, deliveries: [delivery({})] }).delivery_addresses as { is_default: boolean }[])[0].is_default).toBe(true);
});

test("lista do IBGE acha a cidade escrita sem acento", async () => {
  const list = await loadMunicipalities();
  expect(Object.keys(list)).toHaveLength(27);
  expect(findMunicipality(list, "MT", "JUARA")).toEqual({ city: "Juara", city_code: "5105101" });
  expect(findMunicipality(list, "MT", "varzea grande")?.city).toBe("Várzea Grande");
  expect(findMunicipality(list, "MT", "Cidade que não existe")).toBeNull();
});

test("grava e reabre os três tipos de endereço; salvar sem a aba não apaga", async () => {
  const service = await import("../../src/demo/services/customerService");
  const addresses: CustomerAddresses = { main: juara, billingSameAsMain: false, billing: { ...juara, street: "Rua da Cobrança", phone: "66999123456" }, deliveries: [delivery({ name: "Sítio Teste", state_registration: "13.456.789-0" })] };
  const created = await service.createCustomer({ legalName: "Cliente Endereço", addresses });
  expect(toAddresses(await service.getCustomer(created.id))).toMatchObject({ billingSameAsMain: false, billing: { street: "Rua da Cobrança", phone: "(66) 99912-3456" }, deliveries: [{ id: "a", name: "Sítio Teste", is_default: true }] });
  expect((await service.listCustomers()).find((row) => row.id === created.id)?.city).toBe("Juara");
  const updated = await service.updateCustomer(created.id, { legalName: "Cliente Endereço 2" }, created);
  expect(toAddresses(updated).deliveries).toHaveLength(1);
  await expect(service.updateCustomer(created.id, { legalName: "X", addresses: { ...addresses, billing: emptyAddress } }, created)).rejects.toThrow("Informe a rua");
});

test("local de entrega vale como propriedade na visita, sem repetir a que já existia", async () => {
  const customers = await import("../../src/demo/services/customerService");
  const visits = await import("../../src/demo/services/visitService");
  const addresses = (deliveries: CustomerAddresses["deliveries"]): CustomerAddresses => ({ main: juara, billingSameAsMain: true, billing: emptyAddress, deliveries });
  const created = await customers.createCustomer({ legalName: "Cliente Propriedades", addresses: addresses([]) });
  await visits.saveProperty({ customerId: created.id, name: "Fazenda Modelo", city: null, state: null });
  await visits.saveProperty({ customerId: created.id, name: "Retiro Só Visita", city: null, state: null });
  const before = await visits.listProperties(created.id);

  await customers.updateCustomer(created.id, { legalName: "Cliente Propriedades", addresses: addresses([delivery({ id: "e1", name: " fazenda modelo" }), delivery({ id: "e2", name: "Sítio Novo" }), delivery({ id: "e3", name: "" })]) }, created);
  const after = await visits.listProperties(created.id);
  expect(after.map((item) => item.name)).toEqual(["fazenda modelo", "Retiro Só Visita", "Sítio Novo"]);
  expect(after[0]).toMatchObject({ id: before.find((item) => item.name === "Fazenda Modelo")?.id, delivery_address_id: "e1", city: "Juara" });

  await customers.updateCustomer(created.id, { legalName: "Cliente Propriedades", addresses: addresses([delivery({ id: "e2", name: "Sítio Renomeado" })]) }, created);
  expect((await visits.listProperties(created.id)).map((item) => item.name)).toEqual(["Retiro Só Visita", "Sítio Renomeado"]);
});
