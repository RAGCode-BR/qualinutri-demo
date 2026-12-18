import { useEffect, useRef, useState } from "react";
import { useAuth } from "../../app/AuthProvider";
import { Dialog } from "../../components/Dialog";
import { limitBasis, readCustomerCredit, saveCustomerCredit } from "../../demo/services/customerCreditService";
import { listCustomerDocuments, saveCustomerFiles } from "../../demo/services/customerDocumentService";
import { db } from "../../demo/store/db";
import { can } from "../../domain/access/permissions";
import { findMunicipality, loadMunicipalities } from "../../domain/address/municipalities";
import { validatePhone } from "../../domain/contacts/brazilianPhone";
import { addressProblems, toAddresses, type AddressProblem, type CustomerAddress, type CustomerAddresses } from "../../domain/customers/addresses";
import { creditProblems, emptyCredit, type CreditField, type CreditProblem, type CustomerCredit } from "../../domain/customers/credit";
import { suggestLimit } from "../../domain/customers/creditLimit";
import { fileChanges, hasFileChanges, type CustomerFileKind, type FileDraft } from "../../domain/customers/files";
import { formatProblems, requiredProblems, toIdentification, type CustomerIdentification, type FieldProblem, type IdentificationField } from "../../domain/customers/identification";
import { observationProblems, toObservations, type CustomerObservations, type ObservationField, type ObservationProblem } from "../../domain/customers/observations";
import { emptyPersonal, personalProblems, toPersonal, type CustomerPersonal, type PersonalField, type PersonalProblem } from "../../domain/customers/personal";
import { referenceProblems, toReferences, type CustomerReferences, type ReferenceKind, type ReferenceProblem } from "../../domain/customers/references";
import { salesLinkProblems, toSalesLinks, type CustomerSalesLinks, type SalesLinkField, type SalesLinkProblem } from "../../domain/customers/salesLinks";
import { taxProblems, toTax, type CustomerTax, type TaxField, type TaxProblem } from "../../domain/customers/tax";
import { validateDocument } from "../../domain/documents/brazilianDocument";
import { createCustomer, listCustomerSuggestions, updateCustomer, type Customer, type CustomerSuggestions } from "../../services/customerService";
import type { CustomerInput } from "../../types/customer";
import { sourceField } from "./customerSourceFields";
import { AddressTab, addressFieldId, type AddressPage } from "./form/AddressTab";
import { CreditTab, creditFieldId } from "./form/CreditTab";
import { IdentificationTab, identificationFieldId } from "./form/IdentificationTab";
import { ImagesTab } from "./form/ImagesTab";
import { ObservationsTab, observationFieldId } from "./form/ObservationsTab";
import { PersonalTab, personalFieldId } from "./form/PersonalTab";
import { ReferencesTab, referenceFieldId } from "./form/ReferencesTab";
import { SalesLinksTab, salesLinkFieldId } from "./form/SalesLinksTab";
import { TaxTab, taxFieldId } from "./form/TaxTab";

type CustomerFormDialogProps = {
  /** Cliente em edição; ausente para um cadastro novo. */
  customer?: Customer;
  onClose: () => void;
  onSaved: (message: string) => void;
};

/** Cada bloco do cadastro é uma aba. Novas abas entram aqui. */
const TABS = [
  { id: "identification", label: "Identificação" },
  { id: "address", label: "Endereço" },
  { id: "personal", label: "Pessoa física" },
  { id: "observations", label: "Observações" },
  { id: "references", label: "Referências" },
  { id: "tax", label: "Tributação" },
  { id: "credit", label: "Confidencial" },
  { id: "salesLinks", label: "Tabelas" },
  { id: "images", label: "Imagens" },
] as const;
type TabId = (typeof TABS)[number]["id"];

type Problem = FieldProblem | AddressProblem | PersonalProblem | ObservationProblem | ReferenceProblem | TaxProblem | CreditProblem | SalesLinkProblem;

const isAddress = (problem: Problem): problem is AddressProblem => "scope" in problem;
const isPersonal = (problem: Problem): problem is PersonalProblem => "block" in problem && problem.block === "personal";
const isObservation = (problem: Problem): problem is ObservationProblem => "block" in problem && problem.block === "observations";
const isReference = (problem: Problem): problem is ReferenceProblem => "block" in problem && problem.block === "references";
const isTax = (problem: Problem): problem is TaxProblem => "block" in problem && problem.block === "tax";
const isCredit = (problem: Problem): problem is CreditProblem => "block" in problem && problem.block === "credit";
const isSalesLink = (problem: Problem): problem is SalesLinkProblem => "block" in problem && problem.block === "salesLinks";
const isIdentification = (problem: Problem): problem is FieldProblem => !isAddress(problem) && !("block" in problem);
const tabOf = (problem: Problem): TabId => isAddress(problem) ? "address" : "block" in problem ? problem.block : "identification";

function toForm(customer?: Customer): CustomerInput {
  if (!customer) return { legalName: "", tradeName: "", document: "", phone: "", email: "", notes: "" };
  return {
    legalName: customer.legal_name,
    tradeName: customer.trade_name,
    document: customer.document,
    phone: customer.phone,
    email: customer.email,
    notes: customer.notes,
  };
}

function changed(next: string | null | undefined, previous: string | null | undefined) {
  return (next?.trim() || null) !== (previous?.trim() || null);
}

const elementOf = (problem: Problem) => document.getElementById(
  isAddress(problem) ? addressFieldId(problem.scope, problem.field) : isPersonal(problem) ? personalFieldId(problem.field)
    : isObservation(problem) ? observationFieldId(problem.field)
      : isReference(problem) ? referenceFieldId(problem.id, problem.field)
        : isTax(problem) ? taxFieldId(problem.field)
          : isCredit(problem) ? creditFieldId(problem.field)
            : isSalesLink(problem) ? salesLinkFieldId(problem.field) : identificationFieldId(problem.field),
);

const localToday = () => new Date().toLocaleDateString("sv-SE");

export function CustomerFormDialog({ customer, onClose, onSaved }: CustomerFormDialogProps) {
  const [today] = useState(localToday);
  const { profile } = useAuth();
  const canCredit = can(profile, "customers.creditLimit");
  const canFiles = can(profile, "customers.documents");
  const [savedIdentification] = useState(() => toIdentification(customer, today));
  const [form, setForm] = useState<CustomerInput>(() => toForm(customer));
  // A maioria dos clientes tem inscrição estadual: o cadastro novo já começa como contribuinte.
  const [identification, setIdentification] = useState<CustomerIdentification>(() => customer ? savedIdentification : { ...savedIdentification, ieIndicator: "contribuinte" });
  const [savedAddresses] = useState(() => toAddresses(customer));
  const [addresses, setAddresses] = useState<CustomerAddresses>(savedAddresses);
  const [addressPage, setAddressPage] = useState<AddressPage>("main");
  const [savedPersonal] = useState(() => customer ? toPersonal(customer.personal_details) : emptyPersonal);
  const [personal, setPersonal] = useState<CustomerPersonal>(savedPersonal);
  const [savedObservations] = useState(() => toObservations(customer));
  const [observations, setObservations] = useState<CustomerObservations>(savedObservations);
  const [savedReferences] = useState(() => toReferences(customer?.customer_references));
  const [references, setReferences] = useState<CustomerReferences>(savedReferences);
  const [referencePage, setReferencePage] = useState<ReferenceKind>("commercial");
  const [savedTax] = useState(() => toTax(customer?.tax_details));
  const [tax, setTax] = useState<CustomerTax>(savedTax);
  const [savedCredit] = useState(() => canCredit && customer ? readCustomerCredit(customer.id) : emptyCredit);
  const [credit, setCredit] = useState<CustomerCredit>(savedCredit);
  const [creditBasis] = useState(() => limitBasis(db.read(), customer?.id));
  const [salesLinks, setSalesLinks] = useState<CustomerSalesLinks>(() => toSalesLinks(customer));
  const [savedFiles] = useState<FileDraft[]>(() => canFiles && customer ? listCustomerDocuments(customer.id) : []);
  const [files, setFiles] = useState(savedFiles);
  const [filePage, setFilePage] = useState<CustomerFileKind>("photo");
  const [suggestions, setSuggestions] = useState<CustomerSuggestions>({ activities: [], regions: [], links: { cost_center: [], carrier: [], veterinarian: [], visit_folder: [], price_table: [] } });
  const [tab, setTab] = useState<TabId>("identification");
  const [problems, setProblems] = useState<Problem[]>([]);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [focusField, setFocusField] = useState<Problem | null>(null);
  const tabList = useRef<HTMLDivElement>(null);

  // Sem as sugestões os campos continuam livres para digitar.
  useEffect(() => { listCustomerSuggestions().then(setSuggestions).catch(() => undefined); }, []);

  // Depois de abrir a aba do primeiro erro, leva o cursor até o campo.
  useEffect(() => {
    if (!focusField) return;
    elementOf(focusField)?.focus();
    setFocusField(null);
  }, [focusField]);

  const clear = (fields: string[]) => setProblems((current) => current.filter((problem) => !isIdentification(problem) || !fields.includes(problem.field)));
  // Empresa não tem dados de pessoa física; o que já estava gravado continua guardado.
  const isCompany = identification.personType === "juridica";
  const tabs = TABS.filter((item) => item.id === "personal" ? !isCompany : item.id === "credit" ? canCredit : item.id !== "images" || canFiles);

  // Acompanha o que está sendo digitado nas outras abas.
  const suggestion = suggestLimit({ personal: isCompany ? null : personal, references, credit, ...creditBasis });

  function findProblems(): Problem[] {
    const found: Problem[] = [];
    if (!form.legalName.trim()) found.push({ field: "legalName", message: "Informe o nome ou a razão social." });
    // Cadastros antigos fora do padrão só são validados no campo que for alterado.
    const document = validateDocument(form.document);
    if (changed(form.document, customer?.document) && !document.valid) found.push({ field: "document", message: document.message });
    const phone = validatePhone(form.phone);
    if (changed(form.phone, customer?.phone) && !phone.valid) found.push({ field: "phone", message: phone.message });
    const email = form.email?.trim() ?? "";
    if (changed(form.email, customer?.email) && email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) found.push({ field: "email", message: "E-mail inválido. Confira o endereço digitado." });
    if (!customer) found.push(...requiredProblems(identification, form));
    found.push(...formatProblems(identification, customer ? savedIdentification : null, today));
    found.push(...addressProblems(addresses, customer ? savedAddresses : null));
    if (!isCompany) found.push(...personalProblems(personal, customer ? savedPersonal : null, today));
    found.push(...observationProblems(observations, customer ? savedObservations : null, today));
    found.push(...referenceProblems(references, customer ? savedReferences : null));
    found.push(...taxProblems(tax, customer ? savedTax : null));
    found.push(...salesLinkProblems(salesLinks));
    if (canCredit) found.push(...creditProblems(credit, customer ? savedCredit : null, today, suggestion.amount));
    return found;
  }

  /** Guarda a pasta depois do cadastro. Falhando só esta parte, o cadastro continua salvo e a mensagem avisa. */
  async function saveFiles(customerId: string) {
    const changes = fileChanges(savedFiles, files);
    if (!hasFileChanges(changes)) return "";
    return saveCustomerFiles(customerId, changes).then(() => "", (failure: Error) => ` A aba Imagens não foi gravada: ${failure.message}`);
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    const found = findProblems();
    setProblems(found);
    setError("");
    if (found.length) {
      // Fica na aba aberta se ela tiver erro; senão, abre a do primeiro. O cursor vai ao campo de cima.
      const target = found.some((problem) => tabOf(problem) === tab) ? tab : tabOf(found[0]);
      const [first] = found.filter((problem) => tabOf(problem) === target)
        .sort((a, b) => elementOf(a)?.compareDocumentPosition(elementOf(b)!) === Node.DOCUMENT_POSITION_PRECEDING ? 1 : -1);
      setTab(target);
      if (isAddress(first)) setAddressPage(first.scope === "main" || first.scope === "billing" ? "main" : "delivery");
      if (isReference(first)) setReferencePage(first.kind);
      setFocusField(first);
      return;
    }

    setSaving(true);
    try {
      // Cidade de cadastro antigo, escrita à mão, ganha o código do IBGE ao salvar.
      const municipalities = await loadMunicipalities().catch(() => null);
      const withCityCode = <T extends CustomerAddress>(address: T): T => municipalities && !address.city_code
        ? { ...address, ...findMunicipality(municipalities, address.state, address.city) } : address;
      const payload: CustomerInput = {
        ...form, identification, observations, references, tax, salesLinks, ...(!isCompany && { personal }),
        addresses: { ...addresses, main: withCityCode(addresses.main), billing: withCityCode(addresses.billing), deliveries: addresses.deliveries.map(withCityCode) },
      };
      if (customer) {
        await updateCustomer(customer.id, payload, { document: customer.document, phone: customer.phone, updated_at: customer.updated_at });
        if (canCredit) await saveCustomerCredit(customer.id, credit);
        onSaved(`${form.legalName.trim()} foi atualizado.${await saveFiles(customer.id)}`);
      } else {
        const created = await createCustomer(payload);
        // O cadastro já existe: falhando só esta parte, tentar de novo criaria outro cliente.
        const creditSaved = !canCredit || await saveCustomerCredit(created.id, credit).then(() => true, () => false);
        onSaved(`${form.legalName.trim()} foi cadastrado${created.code ? ` com o código ${created.code}` : ""}.${creditSaved ? "" : " A aba Confidencial não foi gravada: abra Editar e preencha de novo."}${await saveFiles(created.id)}`);
      }
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Não foi possível salvar o cliente.");
      setSaving(false);
    }
  }

  /** Setas, Home e End trocam de aba, como em qualquer conjunto de abas. */
  function onTabKey(event: React.KeyboardEvent) {
    const index = tabs.findIndex((item) => item.id === tab);
    const next = event.key === "ArrowRight" ? (index + 1) % tabs.length
      : event.key === "ArrowLeft" ? (index + tabs.length - 1) % tabs.length
        : event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : -1;
    if (next < 0) return;
    event.preventDefault();
    setTab(tabs[next].id);
    tabList.current?.querySelectorAll("button")[next]?.focus();
  }

  return (
    <Dialog size="large" title={customer ? "Editar cliente" : "Novo cliente"} onClose={() => { if (!saving) onClose(); }}>
      {/* Validação feita no código: campos antigos não alterados não são conferidos. */}
      <form onSubmit={submit} noValidate className="customer-form">
        <div className="form-tabs" role="tablist" aria-label="Blocos do cadastro" ref={tabList} onKeyDown={onTabKey}>
          {tabs.map((item) => {
            const count = problems.filter((problem) => tabOf(problem) === item.id).length;
            return <button key={item.id} type="button" role="tab" id={`customer-tab-${item.id}`} aria-controls={`customer-panel-${item.id}`} aria-selected={tab === item.id} tabIndex={tab === item.id ? 0 : -1} onClick={() => setTab(item.id)}>
              {item.label}{count > 0 && <span className="form-tab-errors">{count}<span className="sr-only"> {count === 1 ? "campo a corrigir" : "campos a corrigir"}</span></span>}
            </button>;
          })}
        </div>

        <div role="tabpanel" id="customer-panel-identification" aria-labelledby="customer-tab-identification" hidden={tab !== "identification"}>
          <IdentificationTab
            code={customer ? customer.code ?? customer.legacy_code : null}
            basics={form}
            onBasics={(change) => { setForm((current) => ({ ...current, ...change })); clear(Object.keys(change)); }}
            value={identification}
            onChange={(change) => {
              setIdentification((current) => ({ ...current, ...change }));
              // Trocar o indicador ou o tipo de pessoa muda o que é obrigatório.
              clear(Object.keys(change).some((key) => key === "ieIndicator" || key === "personType") ? [...Object.keys(change), "stateRegistration", "document", "rg", "whatsapp", "email"] : Object.keys(change));
            }}
            errors={Object.fromEntries(problems.filter(isIdentification).map((problem) => [problem.field, problem.message])) as Partial<Record<IdentificationField, string>>}
            suggestions={suggestions}
            legacy={{ document: sourceField(customer?.legacy_details ?? null, "document_raw"), registration: sourceField(customer?.legacy_details ?? null, "registration") }}
            maxDate={today}
          />
        </div>
        <div role="tabpanel" id="customer-panel-address" aria-labelledby="customer-tab-address" hidden={tab !== "address"}>
          <AddressTab
            isNew={!customer}
            value={addresses}
            onChange={setAddresses}
            problems={problems.filter(isAddress)}
            onFixed={(scope, fields) => setProblems((current) => current.filter((problem) => !isAddress(problem) || problem.scope !== scope || Boolean(fields && !fields.includes(problem.field))))}
            page={addressPage}
            onPage={setAddressPage}
            customerName={form.legalName}
          />
        </div>
        {!isCompany && <div role="tabpanel" id="customer-panel-personal" aria-labelledby="customer-tab-personal" hidden={tab !== "personal"}>
          <PersonalTab
            value={personal}
            onChange={(change) => {
              setPersonal((current) => ({ ...current, ...change }));
              setProblems((current) => current.filter((problem) => !isPersonal(problem) || !(problem.field in change)));
            }}
            errors={Object.fromEntries(problems.filter(isPersonal).map((problem) => [problem.field, problem.message])) as Partial<Record<PersonalField, string>>}
            legacyBirthDate={sourceField(customer?.legacy_details ?? null, "birth_date")}
            maxDate={today}
          />
        </div>}
        <div role="tabpanel" id="customer-panel-observations" aria-labelledby="customer-tab-observations" hidden={tab !== "observations"}>
          <ObservationsTab
            value={observations}
            onChange={(change) => {
              setObservations((current) => ({ ...current, ...change }));
              setProblems((current) => current.filter((problem) => !isObservation(problem) || !(problem.field in change || "reminder" in change)));
            }}
            errors={Object.fromEntries(problems.filter(isObservation).map((problem) => [problem.field, problem.message])) as Partial<Record<ObservationField, string>>}
            customer={customer}
            minDate={today}
          />
        </div>
        <div role="tabpanel" id="customer-panel-references" aria-labelledby="customer-tab-references" hidden={tab !== "references"}>
          <ReferencesTab
            value={references}
            onChange={setReferences}
            problems={problems.filter(isReference)}
            onFixed={(id, fields) => setProblems((current) => current.filter((problem) => !isReference(problem) || problem.id !== id || Boolean(fields && !fields.includes(problem.field))))}
            page={referencePage}
            onPage={setReferencePage}
          />
        </div>
        <div role="tabpanel" id="customer-panel-tax" aria-labelledby="customer-tab-tax" hidden={tab !== "tax"}>
          <TaxTab
            value={tax}
            onChange={(change) => {
              setTax((current) => ({ ...current, ...change }));
              // O motivo da desoneração decide se a inscrição Suframa é obrigatória.
              setProblems((current) => current.filter((problem) => !isTax(problem) || !(problem.field in change || (problem.field === "suframa" && "icms_relief_reason" in change))));
            }}
            errors={Object.fromEntries(problems.filter(isTax).map((problem) => [problem.field, problem.message])) as Partial<Record<TaxField, string>>}
            mainEmail={form.email ?? ""}
          />
        </div>
        {canCredit && <div role="tabpanel" id="customer-panel-credit" aria-labelledby="customer-tab-credit" hidden={tab !== "credit"}>
          <CreditTab
            value={credit}
            onChange={(change) => {
              setCredit((current) => ({ ...current, ...change }));
              // O tipo de vencimento decide se o dia é obrigatório; o limite, se o motivo é.
              setProblems((current) => current.filter((problem) => !isCredit(problem) || !(problem.field in change || ("due_type" in change && problem.field.startsWith("due_")) || ("limit" in change && problem.field === "limit_reason"))));
            }}
            errors={Object.fromEntries(problems.filter(isCredit).map((problem) => [problem.field, problem.message])) as Partial<Record<CreditField, string>>}
            customerId={customer?.id}
            maxDate={today}
            saved={savedCredit}
            suggestion={suggestion}
          />
        </div>}
        <div role="tabpanel" id="customer-panel-salesLinks" aria-labelledby="customer-tab-salesLinks" hidden={tab !== "salesLinks"}>
          <SalesLinksTab
            value={salesLinks}
            onChange={(change) => {
              setSalesLinks((current) => ({ ...current, ...change, ...("payment_term" in change && { payment_mode: "" }) }));
              // Os dois vendedores são conferidos juntos.
              if ("seller_id" in change || "second_seller_id" in change) setProblems((current) => current.filter((problem) => !isSalesLink(problem)));
            }}
            errors={Object.fromEntries(problems.filter(isSalesLink).map((problem) => [problem.field, problem.message])) as Partial<Record<SalesLinkField, string>>}
            suggestions={suggestions.links}
            canSetSeller={can(profile, "customers.seller")}
          />
        </div>
        {/* Só existe enquanto está aberta: sair da aba desliga a câmera. */}
        {canFiles && <div role="tabpanel" id="customer-panel-images" aria-labelledby="customer-tab-images" hidden={tab !== "images"}>
          {tab === "images" && <ImagesTab value={files} onChange={setFiles} saved={savedFiles} page={filePage} onPage={setFilePage} canDelete={can(profile, "customers.deleteFiles")} />}
        </div>}

        {error && <p className="auth-error" role="alert">{error}</p>}

        <div className="dialog-actions">
          <button type="button" className="secondary-button" disabled={saving} onClick={onClose}>Cancelar</button>
          <button type="submit" className="primary-button" disabled={saving}>{saving ? "Salvando…" : customer ? "Salvar alterações" : "Cadastrar cliente"}</button>
        </div>
      </form>
    </Dialog>
  );
}
