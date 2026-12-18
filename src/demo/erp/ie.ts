import { placeId, registrationProblem, salePlaces, sameIe, type SalePlace } from "../../domain/customers/stateRegistration";
import { readDeliveries } from "../../domain/customers/addresses";
import { saleIdentityProblem } from "../../domain/customers/saleIdentity";
import type { DemoTables, Row } from "../store/types";
import type { IeRecord, IeStatus } from "./types";

type CheckedIe = { ie: string; status: IeStatus | "não consultada" };

/** Última situação informada para uma IE do cliente. */
export const ieRecord = (tables: DemoTables, customerId: string, ie: string | null): IeRecord | undefined =>
  tables.erp.ie.find((item) => item.customerId === customerId && sameIe(item.ie, ie));

/** IE principal: a do cadastro ou, nos clientes da demonstração de antes deste campo, a que só o Fiscal tinha. */
function mainIe(tables: DemoTables, customer: Row<"customers">): string | null {
  if (customer.state_registration || customer.ie_indicator) return customer.state_registration || null;
  const properties = readDeliveries(customer.delivery_addresses);
  return tables.erp.ie.find((item) => item.customerId === customer.id && !properties.some((property) => sameIe(property.state_registration, item.ie)))?.ie ?? null;
}

const withStatus = (tables: DemoTables, customerId: string, ie: string): CheckedIe => ({ ie, status: ieRecord(tables, customerId, ie)?.status ?? "não consultada" });

/** Inscrição estadual principal do cliente, com a situação. */
export function customerIe(tables: DemoTables, customerId: string | null): CheckedIe | null {
  const customer = tables.customers.find((item) => item.id === customerId);
  const ie = customer && mainIe(tables, customer);
  return ie ? withStatus(tables, customer.id, ie) : null;
}

/** IE que vai na nota da venda: a gravada ao confirmar ou, nas vendas antigas, a principal do cliente. */
export function saleIe(tables: DemoTables, quote: Pick<Row<"quotes">, "customer_id" | "state_registration_snapshot"> | undefined): CheckedIe | null {
  if (!quote?.customer_id) return null;
  return quote.state_registration_snapshot ? withStatus(tables, quote.customer_id, quote.state_registration_snapshot) : customerIe(tables, quote.customer_id);
}

export type SaleRegistration = { places: SalePlace[]; place: SalePlace | undefined; problem: string | null };

/** Local e IE da venda, e se o cadastro deixa vender. Sem local escolhido, vale o padrão do cadastro. */
export function saleRegistration(tables: DemoTables, customerId: string | null, chosen: string | null | undefined): SaleRegistration {
  const customer = tables.customers.find((item) => item.id === customerId);
  if (!customer) return { places: [], place: undefined, problem: customerId ? "Cliente não encontrado no cadastro." : "Venda sem cliente: escolha um cliente com inscrição estadual ativa." };
  const places = salePlaces(customer, mainIe(tables, customer));
  const place = chosen ? places.find((item) => item.id === chosen) : places[0];
  const status = place?.ie ? ieRecord(tables, customer.id, place.ie)?.status ?? null : null;
  // Primeiro a IE; com ela em ordem, os documentos da pessoa física (CPF e RG).
  return { places, place, problem: registrationProblem(place, status, customer.ie_indicator) ?? saleIdentityProblem(customer) };
}

/** O mesmo, para uma venda já gravada. */
export function quoteRegistration(tables: DemoTables, quote: Pick<Row<"quotes">, "customer_id" | "delivery_place"> | undefined): SaleRegistration {
  return saleRegistration(tables, quote?.customer_id ?? null, placeId(quote?.delivery_place));
}
