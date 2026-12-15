import { beforeEach, expect, test, vi } from "vitest";
import { referenceColumns, referenceProblems, toReferences, type CustomerReferences } from "../../src/domain/customers/references";
import { installMemoryStorage } from "../demo/memoryStorage";

const none = toReferences(undefined);
const store = { id: "a", name: "Loja Modelo", phone: "6635561234", average_delay: "10", largest_purchase: "5000", overdue_amount: "0", notes: "Paga bem" };
const only = (change: Partial<CustomerReferences>): CustomerReferences => ({ ...none, ...change });

beforeEach(() => { installMemoryStorage(); vi.resetModules(); });

test("cadastro sem referências abre vazio e referência em branco é ignorada", () => {
  expect(none).toEqual({ commercial: [], personal: [], bank: [] });
  expect(referenceProblems(only({ commercial: [{ id: "x" }] }), null)).toEqual([]);
  expect(referenceColumns(only({ commercial: [{ id: "x", name: " " }] }))).toEqual({ customer_references: { commercial: [], personal: [], bank: [] } });
});

test("confere nome, telefone, valores e dias, e aponta o quadro certo", () => {
  expect(referenceProblems(only({ commercial: [store] }), null)).toEqual([]);
  const bad = only({ commercial: [{ ...store, name: "", phone: "123", largest_purchase: "muito", average_delay: "dez" }], bank: [{ id: "b", branch: "001" }] });
  expect(referenceProblems(bad, null).map((item) => `${item.kind}.${item.field}`)).toEqual(["commercial.name", "commercial.phone", "commercial.average_delay", "commercial.largest_purchase", "bank.name"]);
  const old = only({ personal: [{ id: "p", name: "Vizinho", phone: "8123-3842" }] });
  expect(referenceProblems(old, old)).toEqual([]);
});

test("grava números, reabre com a pontuação e não apaga ao salvar sem a aba", async () => {
  const service = await import("../../src/demo/services/customerService");
  const created = await service.createCustomer({ legalName: "Cliente Referência", references: only({ commercial: [store] }) });
  expect(created.customer_references).toMatchObject({ commercial: [{ id: "a", phone: "(66) 3556-1234", average_delay: 10, largest_purchase: 5000, overdue_amount: 0, open_amount: null }] });
  const updated = await service.updateCustomer(created.id, { legalName: "Cliente Referência 2" }, created);
  expect(toReferences(updated.customer_references).commercial[0]).toMatchObject({ average_delay: "10", largest_purchase: "5.000,00", overdue_amount: "0,00", open_amount: "" });
});
