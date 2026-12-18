import type { DemoTables } from "../../src/demo/store/types";

/** IE fictícia ativa: sem ela a venda do cliente não é confirmada. */
export function giveActiveIe(tables: DemoTables, customerId: string, ie = "134567890") {
  const customer = tables.customers.find((item) => item.id === customerId)!;
  Object.assign(customer, { ie_indicator: "contribuinte", state_registration: ie });
  tables.erp.ie = tables.erp.ie.filter((item) => item.customerId !== customerId).concat({ customerId, ie, status: "ativa", checkedAt: "2026-12-01T12:00:00.000Z" });
}
