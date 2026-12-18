import type { Json } from "../../types/database.types";
import { readDeliveries, type AddressRow } from "./addresses";
import { MAIN_PLACE, placeId } from "./stateRegistration";

/**
 * Nome que sai na nota (destinatário da NF-e). Na propriedade com outra inscrição, sai o nome da
 * pessoa com o da propriedade: "Claudineia – Sítio 14 de Maio". A NF-e aceita até 60 caracteres.
 */
export const INVOICE_NAME_MAX = 60;

const clean = (value: string | null | undefined) => (value ?? "").replace(/\s+/g, " ").trim();

/** Sugestão para a propriedade: nome do cliente + nome da propriedade. */
export function suggestedInvoiceName(customerName: string | null | undefined, propertyName: string | null | undefined): string {
  const customer = clean(customerName);
  const property = clean(propertyName);
  return customer && property ? `${customer} – ${property}` : customer || property;
}

export function invoiceNameProblem(value: string | null | undefined): string | null {
  return clean(value).length > INVOICE_NAME_MAX ? `A nota aceita até ${INVOICE_NAME_MAX} caracteres; este tem ${clean(value).length}.` : null;
}

type InvoiceCustomer = AddressRow & { legal_name: string; invoice_name?: string | null };

/**
 * Destinatário da nota de uma venda. Propriedade escolhida: o nome dela na nota (ou a sugestão);
 * endereço principal: o nome na nota do cliente (ou a razão social). Venda antiga, sem local
 * escolhido, usa a entrega padrão, como a inscrição estadual.
 */
export function invoiceNameFor(customer: InvoiceCustomer, chosen?: Json | null): string {
  const deliveries = readDeliveries(customer.delivery_addresses);
  const id = placeId(chosen);
  const saved = chosen && typeof chosen === "object" && !Array.isArray(chosen) ? readDeliveries([chosen])[0] : undefined;
  const delivery = id === MAIN_PLACE ? undefined
    : id ? deliveries.find((item) => item.id === id) ?? saved
    : deliveries.find((item) => item.is_default) ?? deliveries[0];
  const name = delivery
    ? clean(delivery.invoice_name) || suggestedInvoiceName(customer.legal_name, delivery.name)
    : clean(customer.invoice_name) || clean(customer.legal_name);
  return name.slice(0, INVOICE_NAME_MAX).trim();
}
