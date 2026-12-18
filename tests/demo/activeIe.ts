import type { DemoTables } from "../../src/demo/store/types";

/** CPF fictício válido e RG fictício: sem eles a venda de pessoa física não é confirmada. */
export function giveSaleIdentity(customer: { person_type?: string | null; document?: string | null; rg?: string | null }) {
  if (customer.person_type === "juridica") return;
  Object.assign(customer, { person_type: customer.person_type ?? "fisica", document: "529.982.247-25", rg: customer.rg?.trim() || "1234567" });
}

/** IE fictícia ativa, CPF e RG: sem eles a venda do cliente não é confirmada. */
export function giveActiveIe(tables: DemoTables, customerId: string, ie = "134567890") {
  const customer = tables.customers.find((item) => item.id === customerId)!;
  Object.assign(customer, { ie_indicator: "contribuinte", state_registration: ie });
  giveSaleIdentity(customer);
  tables.erp.ie = tables.erp.ie.filter((item) => item.customerId !== customerId).concat({ customerId, ie, status: "ativa", checkedAt: "2026-12-01T12:00:00.000Z" });
}
