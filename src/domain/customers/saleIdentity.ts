import { validateDocument } from "../documents/brazilianDocument";

/**
 * Documentos que a venda exige do cliente pessoa física (o produtor rural): CPF válido e RG.
 * Barra a venda como a inscrição estadual, sem liberação por senha. E-mail e WhatsApp só avisam.
 */
type SaleCustomer = {
  person_type?: string | null;
  document?: string | null;
  rg?: string | null;
  legacy_details?: unknown;
};

/** Documento como veio do cadastro antigo, quando não passou na validação. */
function legacyDocument(details: unknown): string {
  const raw = details && typeof details === "object" && !Array.isArray(details) ? (details as Record<string, unknown>).document_raw : null;
  return typeof raw === "string" ? raw.trim() : "";
}

/** Por que os documentos impedem a venda; null quando está tudo certo (ou é pessoa jurídica). */
export function saleIdentityProblem(customer: SaleCustomer): string | null {
  const document = customer.document?.trim() || legacyDocument(customer.legacy_details);
  const checked = validateDocument(document);
  if (customer.person_type === "juridica" || (!customer.person_type && checked.valid && checked.kind === "cnpj")) return null;

  const missing: string[] = [];
  if (!document) missing.push("CPF");
  else if (!checked.valid || checked.kind !== "cpf") missing.push("CPF válido");
  if (!customer.rg?.trim()) missing.push("RG");
  if (!missing.length) return null;
  const list = missing.length === 1 ? missing[0] : `${missing.slice(0, -1).join(", ")} e ${missing.at(-1)}`;
  return customer.person_type === "fisica"
    ? `Cliente pessoa física sem ${list} no cadastro. Complete o cadastro para vender.`
    : `Cliente sem ${list} no cadastro (ou sem o tipo de pessoa). Complete o cadastro para vender.`;
}
