import { validatePhone } from "../domain/contacts/brazilianPhone";
import { validateDocument } from "../domain/documents/brazilianDocument";
import { addressColumns, addressProblems, toAddresses } from "../domain/customers/addresses";
import { formatProblems, identificationColumns, requiredProblems, toIdentification } from "../domain/customers/identification";
import { observationColumns, observationProblems, toObservations } from "../domain/customers/observations";
import { personalColumns, personalProblems, toPersonal } from "../domain/customers/personal";
import { referenceColumns, referenceProblems, toReferences } from "../domain/customers/references";
import { salesLinkColumns, salesLinkProblems, SUGGESTED_LINKS, toSalesLinks, type SuggestedLink } from "../domain/customers/salesLinks";
import { taxColumns, taxProblems, toTax } from "../domain/customers/tax";
import { supabase } from "../lib/supabase";
import type { CustomerInput } from "../types/customer";
import type { Database } from "../types/database.types";

export type Customer = Database["public"]["Tables"]["customers"]["Row"];

/** Dados resumidos para listas e seletores; a ficha completa vem de getCustomer. */
export type CustomerSummary = Pick<Customer, "id" | "code" | "legal_name" | "trade_name" | "document" | "phone" | "email" | "active" | "legacy_code" | "person_type" | "ie_indicator" | "state_registration" | "rg" | "whatsapp"> & {
  street: string | null;
  city: string | null;
  /** Documento original do cadastro antigo, quando o CPF/CNPJ não pôde ser validado. */
  document_raw: string | null;
};

const SUMMARY_COLUMNS = "id,code,legal_name,trade_name,document,phone,email,active,legacy_code,person_type,ie_indicator,state_registration,rg,whatsapp,street:address->>street,city:address->>city,document_raw:legacy_details->>document_raw";
const LIST_CACHE_MS = 2 * 60_000;
const listCache = new Map<boolean, { at: number; request: Promise<CustomerSummary[]> }>();

/** Esquece a lista guardada; chamada a cada cliente criado, editado ou desativado. */
function invalidateCustomerList() {
  listCache.clear();
}

export class CustomerServiceError extends Error {
  constructor(message = "Não foi possível concluir a operação com o cliente.") {
    super(message);
    this.name = "CustomerServiceError";
  }
}

const CHANGED_ELSEWHERE = "Outra pessoa alterou este cadastro enquanto você editava. Feche, abra o cliente de novo e refaça a alteração.";

function requireClient() {
  if (!supabase) throw new CustomerServiceError("O sistema está sem conexão com o servidor. Contate o administrador.");
  return supabase;
}

/** Erros de validação do banco (22023) já vêm com mensagem para o usuário. */
function toServiceError(error: { code?: string; message?: string } | null) {
  if (error?.code === "23505") return new CustomerServiceError("Já existe um cliente ativo com este CPF/CNPJ.");
  if (error?.code === "22023" && error.message) return new CustomerServiceError(error.message);
  return new CustomerServiceError();
}

function toValidDocument(value: string | null | undefined) {
  const document = validateDocument(value);
  if (!document.valid) throw new CustomerServiceError(document.message);
  return document.formatted;
}

function toValidPhone(value: string | null | undefined) {
  const phone = validatePhone(value);
  if (!phone.valid) throw new CustomerServiceError(phone.message);
  return phone.formatted;
}

function changed(next: string | null | undefined, previous: string | null | undefined) {
  return (next?.trim() || null) !== (previous?.trim() || null);
}

function toCustomerPayload(input: CustomerInput) {
  const legalName = input.legalName.trim();
  if (!legalName) throw new CustomerServiceError("Informe o nome ou a razão social do cliente.");
  return {
    legal_name: legalName,
    trade_name: input.tradeName?.trim() || null,
    email: input.email?.trim() || null,
    // Endereços só são enviados quando vêm no formulário, para não apagar o que já existe.
    ...(input.addresses && addressColumns(input.addresses)),
    ...(input.personal && personalColumns(input.personal)),
    ...(input.observations && observationColumns(input.observations)),
    ...(input.references && referenceColumns(input.references)),
    ...(input.tax && taxColumns(input.tax)),
    ...(input.salesLinks && salesLinkColumns(input.salesLinks)),
    notes: input.notes?.trim() || null,
    ...(input.identification && identificationColumns(input.identification)),
  };
}

const localToday = () => new Date().toLocaleDateString("sv-SE");

/** A mesma conferência da tela, para nada passar sem ela. */
function checkInput(input: CustomerInput, saved: Customer | null) {
  const today = localToday();
  const [problem] = [
    ...(input.identification && !saved ? requiredProblems(input.identification, input) : []),
    ...(input.identification ? formatProblems(input.identification, saved && toIdentification(saved, today), today) : []),
    ...(input.addresses ? addressProblems(input.addresses, saved && toAddresses(saved)) : []),
    ...(input.personal ? personalProblems(input.personal, saved && toPersonal(saved.personal_details), today) : []),
    ...(input.observations ? observationProblems(input.observations, saved && toObservations(saved), today) : []),
    ...(input.references ? referenceProblems(input.references, saved && toReferences(saved.customer_references)) : []),
    ...(input.tax ? taxProblems(input.tax, saved && toTax(saved.tax_details)) : []),
    ...(input.salesLinks ? salesLinkProblems(input.salesLinks) : []),
  ];
  if (problem) throw new CustomerServiceError(problem.message);
}

export async function createCustomer(input: CustomerInput): Promise<Customer> {
  const client = requireClient();
  checkInput(input, null);
  const { data, error } = await client
    .from("customers")
    .insert({ ...toCustomerPayload(input), document: toValidDocument(input.document), phone: toValidPhone(input.phone) })
    .select("*")
    .single();
  if (error || !data) throw toServiceError(error);
  invalidateCustomerList();
  return data;
}

/**
 * `previous` traz documento e telefone salvos. Campos que não mudaram não são
 * validados nem enviados: cadastros antigos fora do padrão continuam editáveis.
 */
export async function updateCustomer(
  id: string,
  input: CustomerInput,
  previous?: Pick<Customer, "document" | "phone"> & { updated_at?: string },
): Promise<Customer> {
  const client = requireClient();
  const saved = await getCustomer(id);
  if (previous?.updated_at && saved.updated_at !== previous.updated_at) {
    const { data } = await client.auth.getSession();
    if (saved.updated_by !== data.session?.user.id) throw new CustomerServiceError(CHANGED_ELSEWHERE);
  }
  checkInput(input, saved);
  const payload = {
    ...toCustomerPayload(input),
    ...(changed(input.document, previous?.document) && { document: toValidDocument(input.document) }),
    ...(changed(input.phone, previous?.phone) && { phone: toValidPhone(input.phone) }),
  };
  const { data, error } = await client
    .from("customers")
    .update(payload)
    .eq("id", id)
    // Ninguém mais gravou entre a conferência e esta gravação.
    .eq("updated_at", saved.updated_at)
    .select("*")
    .maybeSingle();
  if (error) throw toServiceError(error);
  if (!data) throw new CustomerServiceError(CHANGED_ELSEWHERE);
  invalidateCustomerList();
  return data;
}

async function fetchCustomerList(includeInactive: boolean): Promise<CustomerSummary[]> {
  const client = requireClient();
  const pageSize = 500;
  const customers: CustomerSummary[] = [];
  for (let offset = 0; ; offset += pageSize) {
    let query = client.from("customers").select(SUMMARY_COLUMNS).order("legal_name").order("id").range(offset, offset + pageSize - 1);
    if (!includeInactive) query = query.eq("active", true);
    const { data, error } = await query;
    if (error || !data) throw new CustomerServiceError();
    customers.push(...(data as unknown as CustomerSummary[]));
    if (data.length < pageSize) return customers;
  }
}

/**
 * Lista resumida de clientes, buscada em páginas de 500 (limite da API).
 * Calculadora, Orçamentos, Visitas e Clientes compartilham a mesma resposta
 * por 2 minutos, em vez de baixar a lista inteira a cada tela.
 */
export function listCustomers(includeInactive = false): Promise<CustomerSummary[]> {
  const cached = listCache.get(includeInactive);
  if (cached && Date.now() - cached.at < LIST_CACHE_MS) return cached.request;
  const request = fetchCustomerList(includeInactive);
  listCache.set(includeInactive, { at: Date.now(), request });
  // Falha não fica guardada: a próxima chamada tenta de novo.
  request.catch(() => { if (listCache.get(includeInactive)?.request === request) listCache.delete(includeInactive); });
  return request;
}

export async function getCustomer(id: string): Promise<Customer> {
  const client = requireClient();
  const { data, error } = await client.from("customers").select("*").eq("id", id).maybeSingle();
  if (error || !data) throw new CustomerServiceError("Cliente não encontrado ou indisponível.");
  return data;
}

export type CustomerSuggestions = { activities: string[]; regions: string[]; links: Record<SuggestedLink, string[]> };

/** Valores já usados nos cadastros, para sugerir ao digitar. */
export async function listCustomerSuggestions(): Promise<CustomerSuggestions> {
  const { data, error } = await requireClient().from("customers").select("activity,delivery_region,sales_defaults")
    .or("activity.not.is.null,delivery_region.not.is.null,sales_defaults.not.is.null").limit(1000);
  if (error || !data) throw new CustomerServiceError();
  const unique = (values: (string | null)[]) => [...new Set(values.filter((value): value is string => Boolean(value)))].sort((a, b) => a.localeCompare(b, "pt-BR"));
  const links = data.map(toSalesLinks);
  return {
    activities: unique(data.map((row) => row.activity)), regions: unique(data.map((row) => row.delivery_region)),
    links: Object.fromEntries(SUGGESTED_LINKS.map((field) => [field, unique(links.map((row) => row[field]))])) as CustomerSuggestions["links"],
  };
}

export async function deactivateCustomer(id: string): Promise<void> {
  const client = requireClient();
  const { error } = await client.from("customers").update({ active: false }).eq("id", id);
  if (error) throw new CustomerServiceError();
  invalidateCustomerList();
}

/** Só o administrador; o banco confere e recusa os demais. */
export async function deleteCustomerNote(customerId: string, noteId: string): Promise<void> {
  const { error } = await requireClient().rpc("delete_customer_note", { p_customer_id: customerId, p_note_id: noteId });
  if (error?.code === "42501") throw new CustomerServiceError(error.message);
  if (error) throw toServiceError(error);
}
