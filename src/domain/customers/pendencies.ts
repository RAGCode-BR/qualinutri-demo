import { validatePhone } from "../contacts/brazilianPhone";
import { validateDocument } from "../documents/brazilianDocument";
import { isRuralProducer } from "./identification";

type CustomerFields = {
  document: string | null;
  /** Documento como veio do cadastro antigo, quando não passou na validação. */
  document_raw?: string | null;
  phone: string | null;
  email: string | null;
  person_type?: string | null;
  ie_indicator?: string | null;
  state_registration?: string | null;
  rg?: string | null;
  whatsapp?: string | null;
  street?: string | null;
  city?: string | null;
};

/**
 * O que falta ou está errado no cadastro. Aqui só avisa e não impede editar. Na venda, CPF e RG
 * da pessoa física barram (saleIdentity.ts), como a inscrição estadual; o resto não.
 * RG e WhatsApp só são cobrados do produtor rural.
 */
export function customerPendencies({ document, document_raw, phone, email, whatsapp, ...fields }: CustomerFields): string[] {
  const pendencies: string[] = [];
  const documentText = document?.trim() || document_raw?.trim();
  if (!documentText) pendencies.push("CPF/CNPJ");
  else if (!validateDocument(documentText).valid) pendencies.push("CPF/CNPJ válido");
  const ruralProducer = isRuralProducer({ personType: fields.person_type, ieIndicator: fields.ie_indicator });
  if (fields.ie_indicator === "contribuinte" && !fields.state_registration?.trim()) pendencies.push("inscrição estadual");
  if (ruralProducer && !fields.rg?.trim()) pendencies.push("RG");
  if (ruralProducer && !whatsapp?.trim()) pendencies.push("WhatsApp");
  if (!phone?.trim() && !whatsapp?.trim()) pendencies.push("telefone");
  else if (phone?.trim() && !validatePhone(phone).valid) pendencies.push("telefone válido");
  if (!email?.trim()) pendencies.push("e-mail");
  else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) pendencies.push("e-mail válido");
  // Sem o campo na consulta não dá para dizer que falta.
  if (fields.street !== undefined && (!fields.street?.trim() || !fields.city?.trim())) pendencies.push("endereço");
  return pendencies;
}
