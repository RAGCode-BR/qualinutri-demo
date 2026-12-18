import { useEffect, useMemo, useState } from "react";
import { useAuth } from "../../app/AuthProvider";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { Dialog } from "../../components/Dialog";
import type { Customer } from "../../services/customerService";
import { listQuotes, type SavedQuoteSummary } from "../../services/quoteService";
import { deactivateProperty, listCustomerVisits, listProperties, listSellers, saveProperty, type CustomerProperty, type Seller, type Visit } from "../../services/visitService";
import { formatCurrency } from "../../utils/formatters";
import { quoteStatusLabels } from "../quotes/quoteStatus";
import { notDoneReasonLabels, visitStatusLabels, visitTypeLabels, type NotDoneReason, type VisitStatus, type VisitType } from "../visits/visitModel";
import { Select } from "../../components/Select";
import { CustomerCreditDetails } from "./CustomerCredit";
import { CustomerFilesDetails } from "./CustomerFiles";
import { CustomerPaymentsDetails } from "./CustomerPayments";
import { CustomerNotes, CustomerReminder } from "./CustomerNotes";
import { sourceField } from "./customerSourceFields";
import { can } from "../../domain/access/permissions";
import { cityLine, mapUrl, streetLine, toAddresses, type CustomerAddress } from "../../domain/customers/addresses";
import { IeSituationLine } from "./IeSituation";
import { suggestedInvoiceName } from "../../domain/customers/invoiceName";
import { PURCHASE_BAND_LABEL, purchaseSummary } from "../../domain/customers/purchaseBand";
import { useDemoTables } from "../../demo/app/useDemoTables";
import { today } from "../../demo/store/ids";
import { CUSTOMER_KINDS, IE_INDICATORS, optionLabel, PERSON_TYPES, readContacts } from "../../domain/customers/identification";
import { activeReminder } from "../../domain/customers/observations";
import { customerPendencies } from "../../domain/customers/pendencies";
import { HOUSING_TYPES, MARITAL_STATUSES, SEXES, toPersonal } from "../../domain/customers/personal";
import { REFERENCE_KINDS, toReferences } from "../../domain/customers/references";
import { COLLECTORS, paymentText, toSalesLinks } from "../../domain/customers/salesLinks";
import { GOVERNMENT_ENTITIES, ICMS_RELIEF_REASONS, ISS_LIABILITY, ISS_WITHHOLDING, ISS_WITHHOLDING_AGENT, toTax, YES_NO } from "../../domain/customers/tax";
import { formatCnae } from "../../domain/tax/cnae";
import { BRAZILIAN_STATES } from "../../domain/address/brazilianAddress";

const STATES = BRAZILIAN_STATES;

const formatDate = (value: string | null) => value ? value.split("-").reverse().join("/") : "";

type PropertyDraft = { id?: string; name: string; city: string; state: string };

/** Ficha do cliente: propriedades, visitas e vendas. */
export function CustomerDetailDialog({ customer, onClose }: { customer: Customer; onClose: () => void }) {
  const { profile } = useAuth();
  const tables = useDemoTables();
  const purchases = useMemo(() => purchaseSummary(tables.quotes, customer.id, today()), [tables, customer.id]);
  const [properties, setProperties] = useState<CustomerProperty[]>([]);
  const [visits, setVisits] = useState<Visit[]>([]);
  const [quotes, setQuotes] = useState<SavedQuoteSummary[]>([]);
  const [sellers, setSellers] = useState<Seller[] | null>(null);
  const [draft, setDraft] = useState<PropertyDraft | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [removing, setRemoving] = useState<CustomerProperty | null>(null);
  const [load, setLoad] = useState<Record<"properties" | "visits" | "quotes", "loading" | "ready" | "error">>({ properties: "loading", visits: "loading", quotes: "loading" });
  const mark = (key: keyof typeof load, state: "ready" | "error") => setLoad((current) => ({ ...current, [key]: state }));

  async function reloadProperties() {
    setProperties(await listProperties(customer.id));
  }

  function loadAll() {
    setLoad({ properties: "loading", visits: "loading", quotes: "loading" });
    reloadProperties().then(() => mark("properties", "ready")).catch(() => mark("properties", "error"));
    listCustomerVisits(customer.id).then((rows) => { setVisits(rows); mark("visits", "ready"); }).catch(() => mark("visits", "error"));
    listQuotes({ customer: customer.id }).then((rows) => { setQuotes(rows); mark("quotes", "ready"); }).catch(() => mark("quotes", "error"));
  }

  useEffect(() => { loadAll(); }, [customer.id]);
  useEffect(() => { if (customer.seller_id) listSellers().then(setSellers).catch(() => undefined); }, [customer.seller_id]);

  /** Texto de carregamento ou de erro da seção; null quando os dados estão prontos. */
  function sectionState(key: keyof typeof load) {
    if (load[key] === "loading") return <p className="muted">Carregando…</p>;
    if (load[key] === "error") {
      return <p className="auth-error" role="alert">Não foi possível carregar. <button type="button" className="link-button" onClick={loadAll}>Tentar novamente</button></p>;
    }
    return null;
  }

  async function submitProperty(event: React.FormEvent) {
    event.preventDefault();
    if (!draft || saving) return;
    if (!draft.name.trim()) return setError("Informe o nome da propriedade.");
    const sameName = (name: string) => name.trim().toLocaleLowerCase("pt-BR") === draft.name.trim().toLocaleLowerCase("pt-BR");
    if (properties.some((property) => property.id !== draft.id && sameName(property.name))) return setError("Este cliente já tem uma propriedade ou um local de entrega com este nome.");
    setSaving(true);
    setError("");
    try {
      await saveProperty({ id: draft.id, customerId: customer.id, name: draft.name, city: draft.city, state: draft.state });
      setDraft(null);
      await reloadProperties();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Não foi possível salvar a propriedade.");
    } finally {
      setSaving(false);
    }
  }

  async function removeProperty(property: CustomerProperty) {
    await deactivateProperty(property.id);
    setRemoving(null);
    await reloadProperties();
  }

  // Os locais de entrega já aparecem na seção deles; aqui ficam só as propriedades sem entrega.
  const otherProperties = properties.filter((property) => !property.delivery_address_id);
  const hasDeliveryProperties = otherProperties.length < properties.length;
  const propertyName = (id: string | null) => properties.find((property) => property.id === id)?.name;
  const visitDate = (visit: Visit) => visit.visited_date ?? visit.scheduled_date;
  const lastVisit = visits.find((visit) => visit.status === "completed");
  const source = customer.legacy_details;
  const pendencies = customerPendencies({ ...customer, document_raw: sourceField(source, "document_raw"), street: sourceField(customer.address, "street"), city: sourceField(customer.address, "city") });
  const contactFacts = [
    ["Código", customer.code ?? customer.legacy_code],
    ["Tipo", optionLabel(CUSTOMER_KINDS, customer.kind)],
    ["Tipo de pessoa", optionLabel(PERSON_TYPES, customer.person_type)],
    ["Nome fantasia", customer.trade_name],
    ["Nome que sai na nota", customer.invoice_name],
    ["CPF/CNPJ", customer.document ?? sourceField(source, "document_raw")],
    ["Indicador da inscrição estadual", optionLabel(IE_INDICATORS, customer.ie_indicator)],
    ["Inscrição estadual", customer.state_registration],
    ["RG", customer.rg && [customer.rg, customer.rg_issuer, customer.rg_state].filter(Boolean).join(" · ")],
    ["Emissão do RG", formatDate(customer.rg_issued_on ?? null)],
    ["Inscrição estadual/RG no cadastro antigo", sourceField(source, "registration")],
    ["Órgão expedidor", sourceField(source, "agency")],
    ["Telefone 1", customer.phone],
    ["Telefone 2", customer.phone_secondary ?? sourceField(source, "phone_secondary")],
    ["WhatsApp", customer.whatsapp],
    ...readContacts(customer.contacts).map((contact) => [contact.role ? `Contato · ${contact.role}` : "Contato", [contact.name, contact.phone].filter(Boolean).join(" · ")] as const),
    ["Fax", sourceField(source, "fax")],
    ["Contato", sourceField(source, "contact_name")],
    ["E-mail principal", customer.email],
    ["E-mails no arquivo", sourceField(source, "email_raw")],
    ["Home page", customer.website],
    ["Ramo de atividade/profissão", customer.activity],
    ["Região de entrega", customer.delivery_region],
    ["Faixa de compra", purchases.count === 0 ? PURCHASE_BAND_LABEL.none
      : `${PURCHASE_BAND_LABEL[purchases.band]} · média de ${formatCurrency(purchases.average)} em ${purchases.count} ${purchases.count === 1 ? "venda" : "vendas"} nos últimos 12 meses`],
    ["Renasem / Indea", customer.renasem],
    ["Data de cadastro", formatDate(customer.registered_on ?? null)],
    ["ID de integração", customer.integration_id],
  ] as const;
  const addresses = toAddresses(customer);
  const addressFacts = (item: CustomerAddress, extra: readonly (readonly [string, string])[] = []) => [
    ...extra,
    ["Endereço", streetLine(item)],
    ["Caixa postal / setor", item.po_box],
    ["Bairro", item.district],
    ["Cidade", cityLine(item)],
    ["CEP", item.postal_code],
    ["Telefone", item.phone],
  ] as const;
  const personal = toPersonal(customer.personal_details);
  const reais = (value: string) => value && `R$ ${value}`;
  const personalFacts = customer.person_type === "juridica" ? [] : [
    ["Data de nascimento", formatDate(personal.birth_date || null) || sourceField(source, "birth_date")],
    ["Naturalidade", [personal.birthplace, personal.birth_state].filter(Boolean).join("/")],
    ["Sexo", optionLabel(SEXES, personal.sex)],
    ["Estado civil", optionLabel(MARITAL_STATUSES, personal.marital_status)],
    ["Nome do pai", personal.father_name],
    ["Nome da mãe", personal.mother_name],
    ["Cargo/profissão", personal.occupation],
    ["Renda mensal", reais(personal.income)],
    ["Local de trabalho", personal.employer],
    ["Endereço do trabalho", personal.employer_address],
    ["Telefone do trabalho", personal.employer_phone],
    ["Data de admissão", formatDate(personal.hired_on || null)],
    ["Moradia", optionLabel(HOUSING_TYPES, personal.housing)],
    ["Aluguel", reais(personal.rent)],
    ["Tempo de residência", personal.residence_time],
    ["Patrimônio", reais(personal.assets)],
  ] as const;
  const spouseFacts = customer.person_type === "juridica" ? [] : [
    ["Nome", personal.spouse_name],
    ["Data de nascimento", formatDate(personal.spouse_birth_date || null)],
    ["CPF", personal.spouse_cpf],
    ["RG", personal.spouse_rg],
    ["Naturalidade", personal.spouse_birthplace],
    ["Profissão", personal.spouse_occupation],
    ["Renda mensal", reais(personal.spouse_income)],
    ["Local de trabalho", personal.spouse_employer],
    ["Telefone do trabalho", personal.spouse_employer_phone],
    ["Nome do pai", personal.spouse_father_name],
    ["Nome da mãe", personal.spouse_mother_name],
  ] as const;
  const references = toReferences(customer.customer_references);
  const tax = toTax(customer.tax_details);
  const taxFacts = [
    ["CNAE principal", [formatCnae(tax.cnae), tax.cnae_description].filter(Boolean).join(" · ")],
    ["Margem MVA", tax.mva_margin && `${tax.mva_margin}%`],
    ["Carga média", tax.average_tax_load && `${tax.average_tax_load}%`],
    ["E-mail fiscal (NF-e)", tax.fiscal_email],
    ["Inscrição Suframa", tax.suframa],
    ["Inscrição municipal", tax.municipal_registration],
    ["Motivo da desoneração do ICMS", optionLabel(ICMS_RELIEF_REASONS, tax.icms_relief_reason)],
    ["Optante pelo Simples", optionLabel(YES_NO, tax.simples)],
    ["Autorizado a baixar XML", optionLabel(YES_NO, tax.xml_download)],
    ["Retenção de ISS", optionLabel(ISS_WITHHOLDING, tax.iss_withholding)],
    ["Responsável pela retenção", optionLabel(ISS_WITHHOLDING_AGENT, tax.iss_withholding_agent)],
    ["Exigibilidade do ISS", optionLabel(ISS_LIABILITY, tax.iss_liability)],
    ["CFPS", tax.cfps],
    ["RNTRC (ANTT)", tax.rntrc],
    ["Tipo de ente fiscal", optionLabel(GOVERNMENT_ENTITIES, tax.government_entity)],
  ] as const;
  const links = toSalesLinks(customer);
  const sellerName = (id: string) => id && (sellers ? sellers.find((seller) => seller.id === id)?.name ?? "Vendedor inativo" : "Carregando…");
  const linkFacts = [
    ["Vendedor fixo", sellerName(links.seller_id)],
    ["Vendedor 2", sellerName(links.second_seller_id)],
    ["Condição de pagamento", paymentText(links)],
    ["Portador", optionLabel(COLLECTORS, links.collector)],
    ["Centro de custos", links.cost_center],
    ["Transportadora", links.carrier],
    ["Veterinário", links.veterinarian],
    ["Tabela de preço", links.price_table],
  ] as const;
  const reminder = activeReminder(customer, new Date().toLocaleDateString("sv-SE"));
  const mapLink = (item: CustomerAddress) => { const url = mapUrl(item); return url && <p className="field-hint"><a href={url} target="_blank" rel="noreferrer">Ver no mapa</a></p>; };

  function factList(facts: readonly (readonly [string, string | null | undefined])[]) {
    return <dl className="customer-facts">{facts.filter(([, value]) => Boolean(value)).map(([label, value]) => (
      <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
    ))}</dl>;
  }

  return (
    <Dialog title={customer.legal_name} description={[customer.document, customer.phone, customer.email].filter(Boolean).join(" · ") || undefined} onClose={() => { if (!saving) onClose(); }}>
      {error && <p className="auth-error" role="alert">{error}</p>}
      {reminder && <CustomerReminder text={reminder} />}

      <section className="detail-section" aria-labelledby="detailContact">
        <h3 id="detailContact">Cadastro e contato</h3>
        {pendencies.length > 0 && <p className="field-hint invalid-document">Cadastro incompleto: falta {pendencies.join(", ")}. Complete pelo botão Editar, na lista de clientes.</p>}
        {factList(contactFacts)}
        {customer.state_registration && <IeSituationLine customerId={customer.id} ie={customer.state_registration} />}
        {!customer.document && sourceField(source, "document_raw") && <p className="field-hint">Documento transcrito do arquivo de origem; número inválido ou incompleto. Corrija pelo botão Editar.</p>}
      </section>
      {addressFacts(addresses.main).some(([, value]) => Boolean(value)) && <section className="detail-section" aria-labelledby="detailAddress">
        <h3 id="detailAddress">Endereço principal{addresses.billingSameAsMain && " e de cobrança"}</h3>
        {factList(addressFacts(addresses.main))}
        {mapLink(addresses.main)}
      </section>}
      {!addresses.billingSameAsMain && <section className="detail-section" aria-labelledby="detailBilling">
        <h3 id="detailBilling">Endereço de cobrança</h3>
        {factList(addressFacts(addresses.billing))}
      </section>}
      {addresses.deliveries.map((item, index) => <section key={item.id} className="detail-section" aria-labelledby={`detailDelivery-${index}`}>
        <h3 id={`detailDelivery-${index}`}>Entrega · {item.name || `endereço ${index + 1}`}{addresses.deliveries.length > 1 && item.is_default && " (padrão)"}</h3>
        {factList(addressFacts(item, [["Inscrição estadual", item.state_registration], ["Nome que sai na nota", item.invoice_name || suggestedInvoiceName(customer.legal_name, item.name)]]))}
        {item.state_registration && <IeSituationLine customerId={customer.id} ie={item.state_registration} />}
        {mapLink(item)}
      </section>)}

      {personalFacts.some(([, value]) => Boolean(value)) && <section className="detail-section" aria-labelledby="detailPersonal">
        <h3 id="detailPersonal">Pessoa física</h3>
        {factList(personalFacts)}
      </section>}
      {spouseFacts.some(([, value]) => Boolean(value)) && <section className="detail-section" aria-labelledby="detailSpouse">
        <h3 id="detailSpouse">Cônjuge</h3>
        {factList(spouseFacts)}
      </section>}

      {taxFacts.some(([, value]) => Boolean(value)) && <section className="detail-section" aria-labelledby="detailTax">
        <h3 id="detailTax">Tributação</h3>
        {factList(taxFacts)}
      </section>}
      {linkFacts.some(([, value]) => Boolean(value)) && <section className="detail-section" aria-labelledby="detailLinks">
        <h3 id="detailLinks">Tabelas</h3>
        {factList(linkFacts)}
      </section>}
      {REFERENCE_KINDS.map((kind) => references[kind.id].map((reference, index) => <section key={reference.id} className="detail-section" aria-labelledby={`detailReference-${kind.id}-${index}`}>
        <h3 id={`detailReference-${kind.id}-${index}`}>{kind.title} · {reference.name}</h3>
        {factList(kind.fields.slice(1).map((field) => [field.label, reference[field.name]] as const))}
      </section>))}

      {can(profile, "customers.creditLimit") && <CustomerCreditDetails customerId={customer.id} />}

      {can(profile, "customers.credit") && <CustomerPaymentsDetails key={customer.id} customerId={customer.id} />}

      {can(profile, "customers.documents") && <CustomerFilesDetails customerId={customer.id} />}

      <section className="detail-section" aria-labelledby="detailNotes">
        <h3 id="detailNotes">Observações</h3>
        <CustomerNotes customer={customer} />
      </section>

      <section className="detail-section" aria-labelledby="detailProperties">
        <div className="detail-section-head">
          <h3 id="detailProperties">{hasDeliveryProperties ? "Outras propriedades" : "Propriedades"}</h3>
          {!draft && <button type="button" className="row-button is-primary" onClick={() => setDraft({ name: "", city: "", state: "MT" })}>Nova propriedade</button>}
        </div>
        {draft && (
          <form className="property-form" onSubmit={submitProperty}>
            <div className="field">
              <label htmlFor="propertyName">Nome da propriedade</label>
              <input id="propertyName" required maxLength={120} placeholder="Ex.: Fazenda Boa Vista" value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} />
            </div>
            <div className="form-grid compact">
              <div className="field">
                <label htmlFor="propertyCity">Cidade</label>
                <input id="propertyCity" maxLength={80} value={draft.city} onChange={(event) => setDraft({ ...draft, city: event.target.value })} />
              </div>
              <div className="field">
                <label htmlFor="propertyState">UF</label>
                <Select
                  id="propertyState"
                  value={draft.state}
                  onChange={(value) => setDraft({ ...draft, state: value })}
                  options={[{ value: "", label: "—" }, ...STATES.map((state) => ({ value: state, label: state }))]}
                />
              </div>
            </div>
            <div className="dialog-actions">
              <button type="button" className="secondary-button" disabled={saving} onClick={() => setDraft(null)}>Cancelar</button>
              <button type="submit" className="primary-button" disabled={saving}>{saving ? "Salvando…" : draft.id ? "Salvar propriedade" : "Adicionar propriedade"}</button>
            </div>
          </form>
        )}
        {hasDeliveryProperties && <p className="field-hint">Os locais de entrega acima já aparecem na escolha da propriedade, nas visitas. Cadastre aqui só as propriedades sem entrega.</p>}
        {sectionState("properties") ?? (otherProperties.length === 0 && !draft ? <p className="muted">Nenhuma {hasDeliveryProperties ? "outra " : ""}propriedade cadastrada.</p> : (
          <ul className="detail-list">
            {otherProperties.map((property) => (
              <li key={property.id}>
                <div>
                  <strong>{property.name}</strong>
                  {(property.city || property.state) && <span className="cell-sub">{[property.city, property.state].filter(Boolean).join("/")}</span>}
                </div>
                <div className="detail-actions">
                  <button type="button" className="row-button" disabled={saving} onClick={() => setDraft({ id: property.id, name: property.name, city: property.city ?? "", state: property.state ?? "" })}>Editar</button>
                  <button type="button" className="row-button is-danger" disabled={saving} onClick={() => setRemoving(property)}>Excluir</button>
                </div>
              </li>
            ))}
          </ul>
        ))}
      </section>

      <section className="detail-section" aria-labelledby="detailVisits">
        <div className="detail-section-head">
          <h3 id="detailVisits">Visitas</h3>
          {lastVisit && <span className="cell-sub">Última visita em {formatDate(lastVisit.visited_date)}</span>}
        </div>
        {profile?.role !== "administrador" && <p className="field-hint">Você vê apenas as suas visitas a este cliente.</p>}
        {sectionState("visits") ?? (visits.length === 0 ? <p className="muted">Nenhuma visita registrada.</p> : (
          <ul className="detail-list">
            {visits.slice(0, 20).map((visit) => (
              <li key={visit.id} className="detail-visit">
                <div>
                  <strong>{formatDate(visitDate(visit))}</strong>
                  <span className="cell-sub">
                    {visit.status === "completed"
                      ? [(visit.visit_types as VisitType[]).map((type) => visitTypeLabels[type]).join(", "), propertyName(visit.property_id)].filter(Boolean).join(" · ")
                      : visit.status === "not_done" ? notDoneReasonLabels[visit.not_done_reason as NotDoneReason] : propertyName(visit.property_id) ?? ""}
                  </span>
                  {visit.developed && <p>{visit.developed}</p>}
                </div>
                <span className={`status-badge ${visit.status === "completed" ? "is-approved" : visit.status === "not_done" ? "is-cancelled" : "is-issued"}`}>{visitStatusLabels[visit.status as VisitStatus]}</span>
              </li>
            ))}
          </ul>
        ))}
      </section>

      <section className="detail-section" aria-labelledby="detailQuotes">
        <div className="detail-section-head"><h3 id="detailQuotes">Vendas</h3></div>
        {sectionState("quotes") ?? (quotes.length === 0 ? <p className="muted">Nenhuma venda para este cliente.</p> : (
          <ul className="detail-list">
            {quotes.slice(0, 20).map((quote) => (
              <li key={quote.id}>
                <div>
                  <strong>#{quote.quote_number}</strong>
                  <span className="cell-sub">{new Date(quote.created_at).toLocaleDateString("pt-BR")}</span>
                </div>
                <div className="detail-actions">
                  <span className="strong">{formatCurrency(Number(quote.grand_total))}</span>
                  <span className={`status-badge is-${quote.status}`}>{quoteStatusLabels[quote.status] ?? quote.status}</span>
                </div>
              </li>
            ))}
          </ul>
        ))}
      </section>

      <div className="dialog-actions">
        <button type="button" className="secondary-button" disabled={saving} onClick={onClose}>Fechar</button>
      </div>

      {removing && (
        <ConfirmDialog
          title={`Excluir a propriedade ${removing.name}?`}
          description="Ela sai das listas de visita. Visitas já feitas nela continuam no histórico."
          confirmLabel="Excluir propriedade"
          danger
          onConfirm={() => removeProperty(removing)}
          onClose={() => setRemoving(null)}
        />
      )}
    </Dialog>
  );
}
