import { validateDocument } from "../../domain/documents/brazilianDocument";
import type { Row } from "../store/types";
import type { TgaParty } from "./tga";
export function partyCustomer(p: TgaParty): Row<"customers"> {
  const document = validateDocument(p.document);
  return { id: p.id, legal_name: p.name, trade_name: p.tradeName || null,
    document: document.valid ? document.formatted : null, phone: p.phone || null, email: p.email || null,
    address: { street: p.street, district: p.district, city: p.city, state: p.state, postal_code: p.postalCode },
    notes: `Cadastro importado do TGA (${p.sourceFile}). Situação ativa/inativa no TGA não mapeada; confira antes de operar.`,
    legacy_code: p.code, legacy_details: { document_raw: p.document, registration: p.registration, phone_secondary: p.phoneSecondary, source_file: p.sourceFile, company: p.company },
    active: p.active, created_at: p.importedAt, updated_at: p.importedAt, created_by: null, updated_by: null };
}
