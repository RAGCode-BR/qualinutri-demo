import { beforeEach, expect, test, vi } from "vitest";
import { installMemoryStorage } from "../demo/memoryStorage";
import { deliveryPlace, emptyAddress } from "../../src/domain/customers/addresses";
import type { QuoteSnapshot } from "../../src/types/quote";

beforeEach(() => { installMemoryStorage(); vi.resetModules(); });

const main = { ...emptyAddress, street: "Rua Principal", city: "Juara", state: "MT" };
const delivery = (id: string, name: string, stateRegistration: string, isDefault = false) =>
  ({ ...emptyAddress, id, name, street: `Estrada ${name}`, city: "Juara", state: "MT", state_registration: stateRegistration, is_default: isDefault });

async function setup(indicator: string | null, ie: string | null, deliveries: ReturnType<typeof delivery>[] = []) {
  const { db } = await import("../../src/demo/store/db");
  const customers = await import("../../src/demo/services/customerService");
  const quotes = await import("../../src/demo/services/quoteService");
  const { saveIeSituation } = await import("../../src/demo/services/stateRegistrationService");
  const rules = await import("../../src/demo/erp/ie");
  const { setDemoRole } = await import("../../src/demo/app/session");
  setDemoRole("administrador");
  const customer = await customers.createCustomer({ legalName: "Cliente IE" });
  db.write((tables) => { Object.assign(tables.customers.find((item) => item.id === customer.id)!, { ie_indicator: indicator, state_registration: ie, address: main, delivery_addresses: deliveries, person_type: "fisica", document: "529.982.247-25", rg: "1234567" }); });
  const item = db.read().quote_items[0];
  const sale = (place?: string, status: "approved" | "draft" = "approved"): QuoteSnapshot => ({
    status, calculationVersion: "teste", customerId: customer.id, customerName: "Cliente IE", customerDocument: null,
    priceTableId: null, discountTableId: null, freightTableId: null, handlingRateTableId: null, policyVersionId: null,
    anticipatedPayment: false, anticipatedDiscountPercentage: 0, freightTableName: null, freightZone: null, loadType: null, handlingRatePerTon: 0,
    productSubtotal: 1000, freightTotal: 0, handlingTotal: 0, economyTotal: 0, grandTotal: 1000, notes: null, paymentMode: null,
    deliveryPlace: place ? { id: place, name: "Cópia da venda" } : null,
    items: [{ displayOrder: 0, productId: item.product_id, paymentTermId: null, discountRuleId: null, productName: "Produto X", categoryName: "Rações", weightKg: 40, paymentTerm: "À vista", tableUnitPrice: 100, quantity: 10, lineDiscountPercentage: 0, anticipatedDiscountPercentage: 0, totalDiscountPercentage: 0, finalUnitPrice: 100, economyPerUnit: 0, freightPerUnit: 0, handlingPerUnit: 0, productSubtotal: 1000, freightSubtotal: 0, handlingSubtotal: 0, total: 1000 }],
  });
  return { db, quotes, saveIeSituation, rules, setDemoRole, sale, id: customer.id, row: (id: string) => db.read().quotes.find((quote) => quote.id === id)! };
}

test("só confirma com IE ativa, inclusive para o administrador; o rascunho é aceito", async () => {
  const { db, quotes, saveIeSituation, setDemoRole, sale, id, row } = await setup("contribuinte", "13.456.789-0");
  const before = db.read().quotes.length;
  await expect(quotes.createQuote(sale())).rejects.toThrow("ainda não foi conferida no SINTEGRA");
  expect(db.read().quotes).toHaveLength(before);
  const draft = await quotes.createQuote(sale(undefined, "draft"));
  await saveIeSituation(id, "134567890", "suspensa");
  await expect(quotes.advanceQuoteStatus(draft.id, "approved")).rejects.toThrow("está suspensa");
  expect(row(draft.id).status).toBe("draft");

  setDemoRole("comercial");
  await saveIeSituation(id, "13.456.789-0", "ativa");
  const records = db.read().erp.ie.filter((item) => item.customerId === id);
  expect(records).toHaveLength(1);
  expect(records[0].checkedBy).toBeTruthy();
  const saved = await quotes.createQuote(sale());
  expect(row(saved.id)).toMatchObject({ status: "approved", state_registration_snapshot: "13.456.789-0", delivery_place: { id: "main", street: "Rua Principal" } });

  setDemoRole("consulta");
  await expect(saveIeSituation(id, "134567890", "ativa")).rejects.toThrow("permissão");
});

test("cliente isento, sem IE ou venda sem cliente não compra", async () => {
  const exempt = await setup("isento", null);
  await expect(exempt.quotes.createQuote(exempt.sale())).rejects.toThrow("isento ou não contribuinte");
  await expect(exempt.saveIeSituation(exempt.id, "134567890", "ativa")).rejects.toThrow("não é mais deste cliente");
  const blank = await setup(null, null);
  await expect(blank.quotes.createQuote(blank.sale())).rejects.toThrow("sem inscrição estadual (IE) no cadastro");
  await expect(blank.quotes.createQuote({ ...blank.sale(), customerId: null })).rejects.toThrow("sem cliente");
});

test("cada propriedade usa a IE dela; a escolhida define a IE e o endereço da entrega", async () => {
  const { db, quotes, saveIeSituation, rules, sale, id, row } = await setup("contribuinte", "134567890", [delivery("a", "Sítio A", "130000001"), delivery("b", "Sítio B", "", true)]);
  await saveIeSituation(id, "134567890", "ativa");
  expect(rules.saleRegistration(db.read(), id, null).places.map((place) => [place.id, place.ie])).toEqual([["b", "134567890"], ["a", "130000001"], ["main", "134567890"]]);
  // Sem escolha, o local padrão, que usa a IE principal.
  expect(row((await quotes.createQuote(sale())).id)).toMatchObject({ state_registration_snapshot: "134567890", delivery_place: { id: "b" } });
  await expect(quotes.createQuote(sale("a"))).rejects.toThrow("A situação da IE 130000001");
  await saveIeSituation(id, "130000001", "ativa");
  const saved = row((await quotes.createQuote(sale("a"))).id);
  expect(saved).toMatchObject({ state_registration_snapshot: "130000001", delivery_place: { id: "a", name: "Sítio A" } });

  const customer = () => db.read().customers.find((item) => item.id === id)!;
  expect(deliveryPlace(customer(), saved.delivery_place).street).toBe("Estrada Sítio A");
  expect(deliveryPlace(customer(), { id: "main" }).street).toBe("Rua Principal");
  // O local saiu do cadastro: a venda feita mantém o endereço dela, e a nova precisa escolher outro.
  db.write((tables) => { tables.customers.find((item) => item.id === id)!.delivery_addresses = []; });
  expect(deliveryPlace(customer(), saved.delivery_place).street).toBe("Estrada Sítio A");
  await expect(quotes.createQuote(sale("a"))).rejects.toThrow("saiu do cadastro");
});
