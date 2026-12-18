import { INVOICE_NAME_MAX } from "../../../domain/customers/invoiceName";
import { SINTEGRA_URL } from "../../../domain/customers/stateRegistration";
import { ExternalLink, Globe, Mail, MessageCircle, Plus, Trash2 } from "lucide-react";
import type { ReactNode } from "react";
import { DateInput } from "../../../components/DateInput";
import { Select } from "../../../components/Select";
import { BRAZILIAN_STATES } from "../../../domain/address/brazilianAddress";
import { formatPhoneInput, PHONE_MAX_LENGTH, stripPhone, validatePhone } from "../../../domain/contacts/brazilianPhone";
import {
  CUSTOMER_KINDS, IE_INDICATORS, isRuralProducer, optionLabel, PERSON_TYPES,
  type CustomerContact, type CustomerIdentification, type IdentificationField,
} from "../../../domain/customers/identification";
import { DOCUMENT_MAX_LENGTH, formatDocumentInput, guessDocumentKind, validateDocument } from "../../../domain/documents/brazilianDocument";
import type { CustomerSuggestions } from "../../../services/customerService";
import type { CustomerInput } from "../../../types/customer";
import { FormField, type ControlProps } from "./FormField";

type Basics = Pick<CustomerInput, "legalName" | "tradeName" | "document" | "phone" | "email">;

type Props = {
  code: string | null;
  basics: Basics;
  onBasics: (change: Partial<Basics>) => void;
  value: CustomerIdentification;
  onChange: (change: Partial<CustomerIdentification>) => void;
  errors: Partial<Record<IdentificationField, string>>;
  suggestions: CustomerSuggestions;
  /** Dados do cadastro antigo que ajudam a preencher. */
  legacy: { document: string | null; registration: string | null };
  maxDate: string;
};

const LOOKUP_URL = {
  cpf: "https://servicos.receita.fazenda.gov.br/servicos/cpf/consultasituacao/consultapublica.asp",
  cnpj: "https://solucoes.receita.fazenda.gov.br/servicos/cnpjreva/cnpjreva_solicitacao.asp",
  ie: SINTEGRA_URL,
};

/** Onde focar quando o campo tem erro. */
export const identificationFieldId = (field: IdentificationField) => ({ legalName: "legalName", document: "document", phone: "phone", email: "customerEmail" } as Partial<Record<IdentificationField, string>>)[field] ?? `customer-${field}`;

function siteUrl(value: string) {
  const site = value.trim();
  return /^(https?:\/\/)?[\w-]+(\.[\w-]+)+(\/\S*)?$/i.test(site) ? (/^https?:\/\//i.test(site) ? site : `https://${site}`) : null;
}

export function IdentificationTab({ code, basics, onBasics, value, onChange, errors, suggestions, legacy, maxDate }: Props) {
  const isCompany = value.personType === "juridica";
  const ruralProducer = isRuralProducer(value);
  const noRegistration = value.ieIndicator === "isento" || value.ieIndicator === "nao_contribuinte";
  const whatsapp = validatePhone(value.whatsapp);
  const site = siteUrl(value.website);

  const field = (name: IdentificationField, label: string, control: (props: ControlProps) => ReactNode, options: { hint?: ReactNode; action?: ReactNode; required?: boolean; className?: string } = {}) => (
    <FormField id={identificationFieldId(name)} label={label} error={errors[name]} {...options}>{control}</FormField>
  );

  const lookup = (href: string, label: string) => <a className="field-link" href={href} target="_blank" rel="noreferrer"><ExternalLink size={13} aria-hidden="true" /> {label}</a>;

  function changeDocument(text: string) {
    const document = formatDocumentInput(text);
    onBasics({ document });
    // CPF ou CNPJ completo já define o tipo de pessoa; depois dá para trocar.
    const check = validateDocument(document);
    if (check.valid && check.kind) onChange({ personType: check.kind === "cpf" ? "fisica" : "juridica" });
  }

  const phoneInput = (text: string, set: (text: string) => void) => ({
    type: "tel", inputMode: "tel" as const, autoComplete: "off", placeholder: "(00) 00000-0000", maxLength: PHONE_MAX_LENGTH,
    value: text, onChange: (event: React.ChangeEvent<HTMLInputElement>) => set(formatPhoneInput(event.target.value)),
  });

  const setContact = (index: number, change: Partial<CustomerContact>) => onChange({ contacts: value.contacts.map((contact, position) => position === index ? { ...contact, ...change } : contact) });
  const documentKind = guessDocumentKind(basics.document);

  const suggestion = (name: "activity" | "deliveryRegion", label: string, options: string[], hint?: string) => field(name, label, (props) => <>
    <input {...props} list={`${props.id}-list`} maxLength={120} autoComplete="off" value={value[name]} onChange={(event) => onChange({ [name]: event.target.value })} />
    <datalist id={`${props.id}-list`}>{options.map((option) => <option key={option} value={option} />)}</datalist>
  </>, { hint });

  return <>
    <div className="customer-grid">
      <div className="field span-2">
        <label htmlFor="customer-kind">Tipo</label>
        <input id="customer-kind" readOnly value={optionLabel(CUSTOMER_KINDS, value.kind) ?? "Cliente"} />
      </div>
      <div className="field">
        <label htmlFor="customer-code">Código</label>
        <input id="customer-code" readOnly value={code ?? ""} placeholder="Automático" />
      </div>
      {field("registeredOn", "Data de cadastro", (props) => <DateInput {...props} max={maxDate} value={value.registeredOn} onChange={(registeredOn) => onChange({ registeredOn })} />)}

      {field("legalName", isCompany ? "Razão social" : value.personType === "fisica" ? "Nome completo" : "Nome ou razão social", (props) => <input {...props} maxLength={200} value={basics.legalName} onChange={(event) => onBasics({ legalName: event.target.value })} />, { required: true, className: "span-2" })}
      <div className="field span-2">
        <label htmlFor="tradeName">Apelido/nome fantasia</label>
        <input id="tradeName" maxLength={200} placeholder="Ex.: Sítio Boa Vista" value={basics.tradeName ?? ""} onChange={(event) => onBasics({ tradeName: event.target.value })} />
      </div>
      {field("invoiceName", "Nome que sai na nota", (props) => <input {...props} maxLength={80} autoComplete="off" placeholder={basics.legalName.trim() || "Ex.: Claudineia – Sítio 14 de Maio"} value={value.invoiceName} onChange={(event) => onChange({ invoiceName: event.target.value })} />, {
        className: "span-2",
        hint: `Vazio: sai o nome acima. Até ${INVOICE_NAME_MAX} caracteres (limite da NF-e). Cada propriedade tem o seu na aba Endereço.`,
      })}

      {field("personType", "Tipo de pessoa", ({ id }) => <Select id={id} value={value.personType} onChange={(personType) => onChange({ personType })} options={[...PERSON_TYPES]} />, { required: true })}
      {field("document", isCompany ? "CNPJ" : value.personType === "fisica" ? "CPF" : "CPF ou CNPJ", (props) => <input {...props} autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={DOCUMENT_MAX_LENGTH} value={basics.document ?? ""} onChange={(event) => changeDocument(event.target.value)} />, {
        required: ruralProducer,
        action: lookup(documentKind === "cnpj" || isCompany ? LOOKUP_URL.cnpj : LOOKUP_URL.cpf, "Receita"),
        hint: legacy.document && !basics.document ? <span className="invalid-document">No cadastro antigo: {legacy.document} (inválido)</span> : undefined,
      })}
      {field("ieIndicator", "Indicador da inscr. estadual", ({ id }) => <Select id={id} value={value.ieIndicator} onChange={(ieIndicator) => onChange({ ieIndicator })} options={[...IE_INDICATORS]} />, { required: true })}
      {field("stateRegistration", "Inscrição estadual", (props) => <input {...props} autoComplete="off" inputMode="numeric" maxLength={20} disabled={noRegistration} value={noRegistration ? "" : value.stateRegistration} onChange={(event) => onChange({ stateRegistration: event.target.value })} />, {
        required: value.ieIndicator === "contribuinte",
        action: noRegistration ? undefined : lookup(LOOKUP_URL.ie, "SINTEGRA"),
        hint: noRegistration ? "Não se aplica a este indicador." : legacy.registration && !value.stateRegistration ? `No cadastro antigo: ${legacy.registration} (IE ou RG)` : undefined,
      })}

      {field("rg", "RG / ID estrangeiro", (props) => <input {...props} autoComplete="off" maxLength={30} value={value.rg} onChange={(event) => onChange({ rg: event.target.value })} />, { required: ruralProducer })}
      {field("rgIssuer", "Órgão expedidor", (props) => <input {...props} autoComplete="off" maxLength={20} placeholder="Ex.: SSP" value={value.rgIssuer} onChange={(event) => onChange({ rgIssuer: event.target.value.toUpperCase() })} />)}
      {field("rgState", "UF do RG", ({ id }) => <Select id={id} value={value.rgState} onChange={(rgState) => onChange({ rgState })} options={[{ value: "", label: "—" }, ...BRAZILIAN_STATES.map((state) => ({ value: state, label: state }))]} />)}
      {field("rgIssuedOn", "Emissão do RG", (props) => <DateInput {...props} max={maxDate} value={value.rgIssuedOn} onChange={(rgIssuedOn) => onChange({ rgIssuedOn })} />)}

      {field("phone", "Telefone 1", (props) => <input {...props} {...phoneInput(basics.phone ?? "", (phone) => onBasics({ phone }))} />)}
      {field("phoneSecondary", "Telefone 2", (props) => <input {...props} {...phoneInput(value.phoneSecondary, (phoneSecondary) => onChange({ phoneSecondary }))} />)}
      {field("whatsapp", "Celular com WhatsApp", (props) => <input {...props} {...phoneInput(value.whatsapp, (number) => onChange({ whatsapp: number }))} />, {
        required: ruralProducer, className: "span-2",
        action: whatsapp.valid && whatsapp.kind ? <a className="field-link" href={`https://wa.me/55${stripPhone(value.whatsapp)}`} target="_blank" rel="noreferrer"><MessageCircle size={13} aria-hidden="true" /> Abrir conversa</a> : undefined,
      })}

      {field("email", "E-mail", (props) => <input {...props} type="email" autoComplete="off" maxLength={200} value={basics.email ?? ""} onChange={(event) => onBasics({ email: event.target.value })} />, {
        required: ruralProducer, className: "span-2",
        action: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(basics.email?.trim() ?? "") ? <a className="field-link" href={`mailto:${basics.email!.trim()}`}><Mail size={13} aria-hidden="true" /> Escrever</a> : undefined,
      })}
      {field("website", "Home page", (props) => <input {...props} autoComplete="off" maxLength={200} value={value.website} onChange={(event) => onChange({ website: event.target.value })} />, {
        className: "span-2",
        action: site ? <a className="field-link" href={site} target="_blank" rel="noreferrer"><Globe size={13} aria-hidden="true" /> Abrir</a> : undefined,
      })}
    </div>

    <fieldset className="customer-contacts" id={identificationFieldId("contacts")} tabIndex={-1}>
      <legend>Contatos</legend>
      {value.contacts.map((contact, index) => (
        <div className="customer-contact" key={index}>
          <input aria-label={`Nome do contato ${index + 1}`} placeholder="Nome" maxLength={120} value={contact.name} onChange={(event) => setContact(index, { name: event.target.value })} />
          <input aria-label={`Função do contato ${index + 1}`} placeholder="Função (ex.: filho, gerente)" maxLength={80} value={contact.role} onChange={(event) => setContact(index, { role: event.target.value })} />
          <input aria-label={`Telefone do contato ${index + 1}`} {...phoneInput(contact.phone, (phone) => setContact(index, { phone }))} />
          <button type="button" className="row-button is-danger" aria-label={`Remover contato ${index + 1}`} onClick={() => onChange({ contacts: value.contacts.filter((_, position) => position !== index) })}><Trash2 size={15} aria-hidden="true" /></button>
        </div>
      ))}
      {errors.contacts && <p className="field-error" role="alert">{errors.contacts}</p>}
      <button type="button" className="link-button customer-add-contact" onClick={() => onChange({ contacts: [...value.contacts, { name: "", role: "", phone: "" }] })}><Plus size={14} aria-hidden="true" /> Adicionar contato</button>
    </fieldset>

    <div className="customer-grid">
      <div className="span-2">{suggestion("activity", "Ramo de atividade/profissão", suggestions.activities)}</div>
      <div className="span-2">{suggestion("deliveryRegion", "Região de entrega", suggestions.regions)}</div>
      {field("renasem", "Renasem / Indea", (props) => <input {...props} autoComplete="off" maxLength={40} value={value.renasem} onChange={(event) => onChange({ renasem: event.target.value })} />, { className: "span-2" })}
      <label className="check-field span-2 customer-active"><input type="checkbox" checked={value.active} onChange={(event) => onChange({ active: event.target.checked })} />Cliente ativo</label>
    </div>
  </>;
}
