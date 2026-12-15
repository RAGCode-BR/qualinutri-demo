import type { DemoTables } from "../store/types";
import type { IeStatus } from "./types";

/** Inscrição estadual do cliente: a consultada no SINTEGRA ou, sem consulta, a digitada no cadastro. */
export function customerIe(tables: DemoTables, customerId: string | null): { ie: string; status: IeStatus | "não consultada" } | null {
  const checked = tables.erp.ie.find((item) => item.customerId === customerId);
  if (checked) return checked;
  const typed = tables.customers.find((item) => item.id === customerId)?.state_registration;
  return typed ? { ie: typed, status: "não consultada" } : null;
}
