import { validateDocument } from "../../domain/documents/brazilianDocument";
import { identificationColumns, toIdentification } from "../../domain/customers/identification";
import { observationColumns, toObservations } from "../../domain/customers/observations";
import type { Row } from "../store/types";
import type { TgaParty } from "./tga";
/** Abas do cadastro ainda sem preenchimento. */
export const emptyCustomerBlocks = {
  address: null, billing_address: null, delivery_addresses: [], personal_details: null, tax_details: null, seller_id: null, second_seller_id: null, sales_defaults: null,
  customer_references: {}, notes_history: [], ...observationColumns(toObservations(undefined)),
} satisfies Partial<Row<"customers">>;

export function partyCustomer(p: TgaParty): Row<"customers"> {
  const document = validateDocument(p.document);
  const registeredOn = p.importedAt.slice(0, 10);
  return { ...identificationColumns(toIdentification(undefined, registeredOn)), registered_on: registeredOn, phone_secondary: p.phoneSecondary || null,
    kind: p.kind === "A" ? "cliente_fornecedor" : "cliente", code: p.code,
    id: p.id, legal_name: p.name, trade_name: p.tradeName || null,
    document: document.valid ? document.formatted : null, phone: p.phone || null, email: p.email || null,
    ...emptyCustomerBlocks,
    address: { street: p.street, district: p.district, city: p.city, state: p.state, postal_code: p.postalCode },
    notes: "Situação cadastral e crédito não conferidos.",
    legacy_code: p.code, legacy_details: { document_raw: p.document, registration: p.registration, phone_secondary: p.phoneSecondary, source_file: p.sourceFile, company: p.company },
    active: p.active, created_at: p.importedAt, updated_at: p.importedAt, created_by: null, updated_by: null };
}
