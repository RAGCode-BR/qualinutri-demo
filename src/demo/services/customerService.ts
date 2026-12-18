import { can } from "../../domain/access/permissions";
import { validatePhone } from "../../domain/contacts/brazilianPhone";
import { validateDocument } from "../../domain/documents/brazilianDocument";
import { addressColumns, addressProblems, readDeliveries, toAddresses } from "../../domain/customers/addresses";
import { formatProblems, identificationColumns, nextCustomerCode, requiredProblems, toIdentification } from "../../domain/customers/identification";
import { observationColumns, observationProblems, toObservations } from "../../domain/customers/observations";
import { personalColumns, personalProblems, toPersonal } from "../../domain/customers/personal";
import { referenceColumns, referenceProblems, toReferences } from "../../domain/customers/references";
import { salesLinkColumns, salesLinkProblems, sellersChanged, SUGGESTED_LINKS, toSalesLinks, type SuggestedLink } from "../../domain/customers/salesLinks";
import { sameIe } from "../../domain/customers/stateRegistration";
import { taxColumns, taxProblems, toTax } from "../../domain/customers/tax";
import type { CustomerInput } from "../../types/customer";
import type { Json } from "../../types/database.types";
import { getDemoViewer, viewerName } from "../app/session";
import { customerIe } from "../erp/ie";
import { keepCustomer, refreshAfterSave } from "../cloud/registrations";
import * as cloud from "../../services/customerService";
import { clone, db, simulateLatency } from "../store/db";
import { cloudWorkspaceEnabled } from "../store/mode";
import { isoDate, newId, today } from "../store/ids";
import { syncDeliveryProperties } from "../store/properties";
import type { Row } from "../store/types";
import { nowIso, requirePermission } from "./common";
import { loadCustomerDocuments } from "./customerDocumentService";
import { listParties } from "../registrations/storage";
import { isCustomer, isSupplier } from "../registrations/tga";
import { emptyCustomerBlocks, partyCustomer } from "../registrations/customer";

export type Customer = Row<"customers">;

export type CustomerSummary = Pick<Customer, "id" | "code" | "legal_name" | "trade_name" | "document" | "phone" | "email" | "active" | "legacy_code" | "person_type" | "ie_indicator" | "state_registration" | "rg" | "whatsapp"> & {
  street: string | null;
  city: string | null;
  document_raw: string | null;
};

export const CustomerServiceError = cloud.CustomerServiceError;

/** Modo nuvem: o banco grava e confere as regras; aqui só se atualiza o que está na tela. */
async function saveInCloud(request: Promise<cloud.Customer>): Promise<Customer> {
  const customer = await request;
  keepCustomer(customer);
  // Propriedades e situação da IE mudam junto.
  await refreshAfterSave();
  return clone(customer);
}

function field(json: Json | null, key: string): string | null {
  if (!json || typeof json !== "object" || Array.isArray(json)) return null;
  const value = (json as Record<string, Json | undefined>)[key];
  return typeof value === "string" && value.trim() ? value : null;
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

function basePayload(input: CustomerInput) {
  const legalName = input.legalName.trim();
  if (!legalName) throw new CustomerServiceError("Informe o nome ou a razão social do cliente.");
  return {
    legal_name: legalName,
    trade_name: input.tradeName?.trim() || null,
    email: input.email?.trim() || null,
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

/** A mesma conferência da tela, para nada passar sem ela. */
function checkInput(input: CustomerInput, saved: Customer | null) {
  const day = isoDate(today());
  const [problem] = [
    ...(input.identification && !saved ? requiredProblems(input.identification, input) : []),
    ...(input.identification ? formatProblems(input.identification, saved && toIdentification(saved, day), day) : []),
    ...(input.addresses ? addressProblems(input.addresses, saved && toAddresses(saved)) : []),
    ...(input.personal ? personalProblems(input.personal, saved && toPersonal(saved.personal_details), day) : []),
    ...(input.observations ? observationProblems(input.observations, saved && toObservations(saved), day) : []),
    ...(input.references ? referenceProblems(input.references, saved && toReferences(saved.customer_references)) : []),
    ...(input.tax ? taxProblems(input.tax, saved && toTax(saved.tax_details)) : []),
    ...(input.salesLinks ? salesLinkProblems(input.salesLinks) : []),
  ];
  if (problem) throw new CustomerServiceError(problem.message);
  if (input.salesLinks && sellersChanged(input.salesLinks, saved) && !can(getDemoViewer(), "customers.seller")) {
    throw new CustomerServiceError("Somente administradores podem definir o vendedor do cliente.");
  }
}

/** Campos da aba "Identificação" ainda sem preenchimento. */
export function blankIdentification(registeredOn: string) {
  return { ...identificationColumns(toIdentification(undefined, registeredOn)), registered_on: registeredOn };
}

async function ensureUniqueDocument(document: string | null, exceptId: string | null) {
  if (!document) return;
  const digits = document.replace(/\D/g, "");
  const duplicate = (await listCustomers(true)).some((customer) => customer.active && customer.id !== exceptId && customer.document?.replace(/\D/g, "") === digits);
  if (duplicate) throw new CustomerServiceError("Já existe um cliente ativo com este CPF/CNPJ.");
}

export function toSummary(customer: Customer): CustomerSummary {
  return {
    id: customer.id,
    code: customer.code ?? customer.legacy_code,
    legal_name: customer.legal_name,
    trade_name: customer.trade_name,
    document: customer.document,
    phone: customer.phone,
    email: customer.email,
    active: customer.active,
    legacy_code: customer.legacy_code,
    person_type: customer.person_type ?? null,
    ie_indicator: customer.ie_indicator ?? null,
    state_registration: customer.state_registration ?? null,
    rg: customer.rg ?? null,
    whatsapp: customer.whatsapp ?? null,
    street: field(customer.address, "street"),
    city: field(customer.address, "city"),
    document_raw: field(customer.legacy_details, "document_raw"),
  };
}

/** O que o gatilho customers_log_note faz no banco: põe a nova observação no histórico, com autor e data. */
function logNote(customer: Customer) {
  const history = Array.isArray(customer.notes_history) ? customer.notes_history : [];
  customer.notes_history = customer.note_entry
    ? [...history, { id: newId(), at: nowIso(), author_id: getDemoViewer().id, author: viewerName(), text: customer.note_entry }] : history;
  customer.note_entry = null;
}

export async function createCustomer(input: CustomerInput): Promise<Customer> {
  requirePermission("customers.edit", CustomerServiceError);
  checkInput(input, null);
  if (cloudWorkspaceEnabled) return saveInCloud(cloud.createCustomer(input));
  const payload = basePayload(input);
  const document = toValidDocument(input.document);
  const phone = toValidPhone(input.phone);
  if (input.identification?.active !== false) await ensureUniqueDocument(document, null);
  const code = await newCustomerCode();
  await simulateLatency(null);
  const at = nowIso();
  const customer: Customer = {
    ...blankIdentification(isoDate(today())), ...emptyCustomerBlocks, id: newId(), code, ...payload, document, phone,
    legacy_code: null, legacy_details: null, created_at: at, updated_at: at, created_by: getDemoViewer().id, updated_by: null,
  };
  logNote(customer);
  db.write((tables) => {
    tables.customers.push(customer);
    syncDeliveryProperties(tables, customer);
  });
  return clone(customer);
}

export async function updateCustomer(id: string, input: CustomerInput, previous?: Pick<Customer, "document" | "phone"> & { updated_at?: string }): Promise<Customer> {
  requirePermission("customers.edit", CustomerServiceError);
  if (cloudWorkspaceEnabled) return saveInCloud(cloud.updateCustomer(id, input, previous));
  const saved = await getCustomer(id);
  checkInput(input, saved);
  const payload = {
    ...basePayload(input),
    ...(changed(input.document, previous?.document) && { document: toValidDocument(input.document) }),
    ...(changed(input.phone, previous?.phone) && { phone: toValidPhone(input.phone) }),
  };
  const active = input.identification?.active ?? saved.active;
  if (active && ("document" in payload || !saved.active)) await ensureUniqueDocument("document" in payload ? payload.document ?? null : saved.document, id);
  const code = saved.code ?? saved.legacy_code ?? await newCustomerCode();
  await simulateLatency(null);
  let updated: Customer | undefined;
  db.write((tables) => {
    const index = tables.customers.findIndex((customer) => customer.id === id);
    if (index < 0) return;
    updated = { ...tables.customers[index], ...payload, code, updated_at: nowIso(), updated_by: getDemoViewer().id };
    logNote(updated);
    tables.customers[index] = updated;
    if (input.addresses) syncDeliveryProperties(tables, updated);
    // A consulta ao SINTEGRA vale para a inscrição consultada; trocada a inscrição, ela não serve mais.
    if (input.identification) {
      const current = [updated.state_registration, ...readDeliveries(updated.delivery_addresses).map((item) => item.state_registration)];
      tables.erp.ie = tables.erp.ie.filter((item) => item.customerId !== id || current.some((ie) => sameIe(ie, item.ie)));
    }
  });
  if (!updated) throw new CustomerServiceError("Cliente não encontrado ou indisponível.");
  return clone(updated);
}

export async function listCustomers(includeInactive = false): Promise<CustomerSummary[]> {
  requirePermission("customers.view", CustomerServiceError);
  // No modo nuvem, os importados já estão entre os clientes do banco.
  const imported = cloudWorkspaceEnabled ? [] : (await listParties()).filter(isCustomer).map(partyCustomer);
  return simulateLatency(() => {
    requirePermission("customers.view", CustomerServiceError);
    return [...new Map([...imported, ...db.read().customers].map(row => [row.id, row])).values()]
      .filter((customer) => includeInactive || customer.active)
      .map(toSummary)
      .sort((a, b) => a.legal_name.localeCompare(b.legal_name, "pt-BR"));
  });
}

export async function getCustomer(id: string): Promise<Customer> {
  requirePermission("customers.view", CustomerServiceError);
  if (cloudWorkspaceEnabled) {
    const [customer] = await Promise.all([cloud.getCustomer(id), can(getDemoViewer(), "customers.documents") ? loadCustomerDocuments(id) : null]);
    keepCustomer(customer);
  } else if (!db.read().customers.some(row => row.id === id)) {
    const imported = (await listParties()).find(row => row.id === id && isCustomer(row));
    if (imported) db.write(tables => {
      if (!tables.customers.some(row => row.id === id)) tables.customers.push(partyCustomer(imported));
    });
  }
  return simulateLatency(() => {
    const customer = db.read().customers.find((item) => item.id === id);
    if (!customer) throw new CustomerServiceError("Cliente não encontrado ou indisponível.");
    // Clientes da demonstração de antes deste campo já tinham a inscrição no Fiscal.
    const stateRegistration = customerIe(db.read(), id)?.ie ?? null;
    return { ...clone(customer), state_registration: customer.ie_indicator ? customer.state_registration : stateRegistration };
  });
}

async function newCustomerCode() {
  return nextCustomerCode((await listCustomers(true)).map((customer) => customer.code));
}

export type CustomerSuggestions = { activities: string[]; regions: string[]; links: Record<SuggestedLink, string[]> };

/** Valores já usados nos cadastros, para sugerir ao digitar. As regiões começam pelas da tabela de frete. */
export async function listCustomerSuggestions(): Promise<CustomerSuggestions> {
  requirePermission("customers.view", CustomerServiceError);
  // Transportadoras já cadastradas como fornecedor, reconhecidas pelo nome.
  const carriers = (await listParties()).filter((party) => isSupplier(party) && /transport|logist|logíst|\bcargas?\b|\bfretes?\b/i.test(party.name)).map((party) => party.name);
  return simulateLatency(() => {
    const { customers, catalog, payables } = db.read();
    const links = customers.map(toSalesLinks);
    const known: Partial<Record<SuggestedLink, (string | undefined)[]>> = {
      carrier: [...carriers, ...payables.filter((item) => item.category === "Frete").map((item) => item.supplier)],
      cost_center: payables.map((item) => item.costCenter),
    };
    const unique = (values: (string | null | undefined)[]) => [...new Set(values.filter((value): value is string => Boolean(value)))].sort((a, b) => a.localeCompare(b, "pt-BR"));
    return {
      activities: unique(customers.map((row) => row.activity)),
      regions: unique([...catalog.regionalFreightRates.map((rate) => rate.location), ...customers.map((row) => row.delivery_region)]),
      links: Object.fromEntries(SUGGESTED_LINKS.map((field) => [field, unique([...(known[field] ?? []), ...links.map((row) => row[field])])])) as CustomerSuggestions["links"],
    };
  });
}

export async function deactivateCustomer(id: string): Promise<void> {
  requirePermission("customers.edit", CustomerServiceError);
  if (cloudWorkspaceEnabled) {
    await cloud.deactivateCustomer(id);
    return refreshAfterSave();
  }
  await getCustomer(id);
  await simulateLatency(null);
  db.write((tables) => {
    const customer = tables.customers.find((item) => item.id === id);
    if (customer) { customer.active = false; customer.updated_at = nowIso(); }
  });
}

/** Só o administrador; a mesma regra de delete_customer_note no banco. */
export async function deleteCustomerNote(customerId: string, noteId: string): Promise<void> {
  requirePermission("customers.deleteNotes", CustomerServiceError);
  if (cloudWorkspaceEnabled) {
    await cloud.deleteCustomerNote(customerId, noteId);
    return refreshAfterSave();
  }
  await simulateLatency(null);
  let found = false;
  db.write((tables) => {
    const customer = tables.customers.find((item) => item.id === customerId);
    if (!customer || !Array.isArray(customer.notes_history)) return;
    const kept = customer.notes_history.filter((note) => !(note && typeof note === "object" && !Array.isArray(note) && note.id === noteId));
    found = kept.length < customer.notes_history.length;
    customer.notes_history = kept;
  });
  if (!found) throw new CustomerServiceError("Esta observação já foi apagada.");
}
