import { INVOICE_NAME_MAX, suggestedInvoiceName } from "../../../domain/customers/invoiceName";
import { Copy, ExternalLink, MapPin, Plus, Trash2 } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Select } from "../../../components/Select";
import { BRAZILIAN_STATES, formatPostalCodeInput, isValidPostalCode, POSTAL_CODE_MAX_LENGTH } from "../../../domain/address/brazilianAddress";
import { findMunicipality, loadMunicipalities, type Municipalities } from "../../../domain/address/municipalities";
import { formatPhoneInput, PHONE_MAX_LENGTH } from "../../../domain/contacts/brazilianPhone";
import {
  COUNTRY_LABEL, emptyAddress, isAddressFieldRequired, mapUrl, splitCoordinates, withoutPhone,
  type AddressProblem, type CustomerAddress, type CustomerAddresses, type DeliveryAddress,
} from "../../../domain/customers/addresses";
import { lookupPostalCode } from "../../../services/postalCodeService";
import { FormField, type ControlProps } from "./FormField";

export type AddressPage = "main" | "delivery";

type Update = (change: (current: CustomerAddresses) => CustomerAddresses) => void;
type Field = AddressProblem["field"];

type Props = {
  isNew: boolean;
  value: CustomerAddresses;
  onChange: Update;
  problems: AddressProblem[];
  /** Campos corrigidos; sem a lista, o endereço inteiro deixa de ter erro. */
  onFixed: (scope: string, fields?: string[]) => void;
  page: AddressPage;
  onPage: (page: AddressPage) => void;
  /** Nome do cliente, para sugerir o nome que sai na nota de cada propriedade. */
  customerName: string;
};

export const addressFieldId = (scope: string, field: Field) => `customer-address-${scope}-${field}`;

const PAGES: { id: AddressPage; label: string }[] = [{ id: "main", label: "Principal / Cobrança" }, { id: "delivery", label: "Entrega" }];

type FieldsProps = {
  scope: string;
  isNew: boolean;
  value: CustomerAddress;
  onChange: (change: Partial<CustomerAddress> | ((current: CustomerAddress) => Partial<CustomerAddress>)) => void;
  errors: Partial<Record<Field, string>>;
  municipalities: Municipalities | null;
  withPhone?: boolean;
  withCoordinates?: boolean;
};

function AddressFields({ scope, isNew, value, onChange, errors, municipalities, withPhone, withCoordinates }: FieldsProps) {
  const [lookup, setLookup] = useState("");
  const wanted = useRef("");
  /** Rua e bairro que vieram do último CEP. */
  const filled = useRef({ street: "", district: "" });

  const field = (name: keyof CustomerAddress, label: string, control: (props: ControlProps) => ReactNode, options: { hint?: ReactNode; action?: ReactNode; className?: string } = {}) => (
    <FormField id={addressFieldId(scope, name)} label={label} error={errors[name]} required={isAddressFieldRequired(scope, name, isNew)} {...options}>{control}</FormField>
  );

  const text = (name: Exclude<keyof CustomerAddress, "state" | "city_code">, maxLength: number, placeholder?: string) => (props: { id: string }) => (
    <input {...props} autoComplete="off" maxLength={maxLength} placeholder={placeholder} value={value[name]} onChange={(event) => onChange({ [name]: event.target.value })} />
  );

  async function changePostalCode(input: string) {
    const postalCode = formatPostalCodeInput(input);
    onChange({ postal_code: postalCode });
    wanted.current = postalCode;
    setLookup("");
    if (!isValidPostalCode(postalCode) || postalCode === value.postal_code) return;
    setLookup("Buscando o endereço…");
    let message = "";
    try {
      const found = await lookupPostalCode(postalCode);
      // A pessoa pode ter trocado o CEP enquanto a busca rodava.
      if (wanted.current !== postalCode) return;
      if (found) {
        // Trocar o CEP troca a rua e o bairro que vieram do anterior; o que a pessoa digitou fica.
        const before = filled.current;
        const next = (field: "street" | "district", text: string) => text.trim() && text !== before[field] ? text : found[field];
        onChange((current) => ({ city: found.city, state: found.state, city_code: found.city_code, street: next("street", current.street), district: next("district", current.district) }));
        filled.current = { street: found.street, district: found.district };
        if (!found.street) message = "Este CEP vale para a cidade toda. Preencha a rua.";
      } else message = "CEP não encontrado. Confira ou preencha à mão.";
    } catch {
      message = "Não deu para buscar o CEP agora. Preencha à mão.";
    }
    if (wanted.current === postalCode) setLookup(message);
  }

  const cities = municipalities?.[value.state];
  const cityCode = value.city_code || (municipalities && findMunicipality(municipalities, value.state, value.city)?.city_code) || "";
  const known = cities?.some(([code]) => code === cityCode);
  const map = mapUrl(value);

  return (
    <div className="customer-grid">
      {field("postal_code", "CEP", (props) => <input {...props} inputMode="numeric" autoComplete="off" maxLength={POSTAL_CODE_MAX_LENGTH} placeholder="00000-000" value={value.postal_code} onChange={(event) => void changePostalCode(event.target.value)} />, {
        hint: lookup && <span role="status">{lookup}</span>,
        action: <a className="field-link" href="https://buscacepinter.correios.com.br/app/endereco/index.php" target="_blank" rel="noreferrer"><ExternalLink size={13} aria-hidden="true" /> Correios</a>,
      })}
      {field("street", "Rua / logradouro", text("street", 200, "Ex.: Rodovia MT-000, km 10"), { className: "span-2" })}
      {field("number", "Número", text("number", 20, "Ex.: 120 ou SN"))}

      {field("complement", "Complemento", text("complement", 120), { className: "span-2" })}
      {field("district", "Bairro", text("district", 120, "Ex.: Zona rural"))}
      {field("po_box", "Caixa postal / setor", text("po_box", 60))}

      {field("state", "UF", ({ id }) => <Select id={id} value={value.state} placeholder="—" onChange={(state) => { if (state !== value.state) onChange({ state, city: "", city_code: "" }); }} options={[
        // UF fora da lista (cadastro antigo) continua visível até ser trocada.
        ...(value.state && !(BRAZILIAN_STATES as readonly string[]).includes(value.state) ? [{ value: value.state, label: value.state }] : []),
        ...BRAZILIAN_STATES.map((state) => ({ value: state, label: state })),
      ]} />)}
      {field("city", "Cidade", (props) => cities || !value.state
        ? <Select id={props.id} aria-describedby={props["aria-describedby"]} className={errors.city ? "is-invalid" : undefined} disabled={!value.state} placeholder={value.state ? "Selecione" : "Escolha a UF primeiro"} value={known ? cityCode : value.city && "outra"} onChange={(code) => { const city = cities?.find(([item]) => item === code); if (city) onChange({ city_code: city[0], city: city[1] }); }} options={[
          // Cidade antiga que não está na lista do IBGE continua visível até ser trocada.
          ...(value.city && !known ? [{ value: "outra", label: value.city }] : []),
          ...(cities ?? []).map(([code, city]) => ({ value: code, label: city })),
        ]} />
        // Sem a lista de cidades (sem internet), o campo continua livre.
        : <input {...props} autoComplete="off" maxLength={120} value={value.city} onChange={(event) => onChange({ city: event.target.value, city_code: "" })} />, {
        className: "span-2",
        action: cityCode ? <span className="field-note">IBGE {cityCode}</span> : undefined,
      })}
      <div className="field">
        <label htmlFor={`customer-address-${scope}-country`}>País</label>
        <input id={`customer-address-${scope}-country`} readOnly value={COUNTRY_LABEL} />
      </div>

      {withCoordinates && <>
        {field("latitude", "Latitude", (props) => <input {...props} autoComplete="off" maxLength={60} placeholder="Ex.: -11.2548" value={value.latitude} onChange={(event) => onChange(splitCoordinates(event.target.value) ?? { latitude: event.target.value })} />, {
          className: "span-2", hint: "Pode colar aqui as duas coordenadas copiadas do mapa.",
        })}
        {field("longitude", "Longitude", text("longitude", 30, "Ex.: -57.5067"), {
          className: "span-2",
          action: map ? <a className="field-link" href={map} target="_blank" rel="noreferrer"><MapPin size={13} aria-hidden="true" /> Ver no mapa</a> : undefined,
        })}
      </>}
      {withPhone && field("phone", "Telefone", (props) => <input {...props} type="tel" inputMode="tel" autoComplete="off" placeholder="(00) 00000-0000" maxLength={PHONE_MAX_LENGTH} value={value.phone} onChange={(event) => onChange({ phone: formatPhoneInput(event.target.value) })} />)}
    </div>
  );
}

/** Campos que deixam de ter erro. A busca do CEP pode voltar sem rua e bairro: esses continuam pendentes. */
function fixedBy(change: Partial<DeliveryAddress> | ((current: CustomerAddress) => Partial<CustomerAddress>), current: CustomerAddress) {
  return typeof change === "function" ? Object.entries(change(current)).filter(([, text]) => text).map(([field]) => field) : Object.keys(change);
}

/** Explica o que sai na nota quando o campo fica vazio, e avisa se a sugestão passa do limite. */
function invoiceHint(suggested: string, typed: string) {
  if (typed.trim()) return `Até ${INVOICE_NAME_MAX} caracteres (limite da NF-e).`;
  if (!suggested) return "Vazio: sai o nome do cliente com o nome da propriedade.";
  return suggested.length > INVOICE_NAME_MAX
    ? `Vazio, sairia "${suggested}", que passa de ${INVOICE_NAME_MAX} caracteres: a nota corta o final. Escreva um nome menor.`
    : `Vazio, sai "${suggested}".`;
}

export function AddressTab({ isNew, value, onChange, problems, onFixed, page, onPage, customerName }: Props) {
  const [municipalities, setMunicipalities] = useState<Municipalities | null>(null);
  useEffect(() => { loadMunicipalities().then(setMunicipalities).catch(() => undefined); }, []);

  const errorsOf = (scope: string) => Object.fromEntries(problems.filter((problem) => problem.scope === scope).map((problem) => [problem.field, problem.message])) as FieldsProps["errors"];

  const changeOf = (scope: "main" | "billing"): FieldsProps["onChange"] => (change) => {
    onChange((current) => ({ ...current, [scope]: { ...current[scope], ...(typeof change === "function" ? change(current[scope]) : change) } }));
    onFixed(scope, fixedBy(change, value[scope]));
  };
  const changeDelivery = (id: string, change: Partial<DeliveryAddress> | ((current: CustomerAddress) => Partial<CustomerAddress>)) => {
    onChange((current) => ({ ...current, deliveries: current.deliveries.map((item) => item.id === id ? { ...item, ...(typeof change === "function" ? change(item) : change) } : item) }));
    const saved = value.deliveries.find((item) => item.id === id);
    if (saved) onFixed(id, fixedBy(change, saved));
  };

  const addDelivery = (address: Partial<CustomerAddress>) => onChange((current) => ({
    ...current,
    deliveries: [...current.deliveries, { ...emptyAddress, ...address, id: crypto.randomUUID(), name: "", state_registration: "", invoice_name: "", is_default: current.deliveries.length === 0 }],
  }));
  const removeDelivery = (id: string) => {
    onChange((current) => {
      const deliveries = current.deliveries.filter((item) => item.id !== id);
      return { ...current, deliveries: deliveries.some((item) => item.is_default) ? deliveries : deliveries.map((item, index) => ({ ...item, is_default: index === 0 })) };
    });
    onFixed(id);
  };

  const hasMain = Boolean(value.main.street.trim() || value.main.city.trim());
  const errorsIn = (id: AddressPage) => problems.filter((problem) => (problem.scope === "main" || problem.scope === "billing") === (id === "main")).length;
  const copyButton = (onClick: () => void) => <button type="button" className="link-button customer-add-contact" disabled={!hasMain} onClick={onClick}><Copy size={14} aria-hidden="true" /> Copiar do principal</button>;

  return <>
    <div className="form-subtabs" role="group" aria-label="Endereços">
      {PAGES.map((item) => <button key={item.id} type="button" aria-pressed={page === item.id} onClick={() => onPage(item.id)}>
        {item.label}{item.id === "delivery" && value.deliveries.length > 0 && ` (${value.deliveries.length})`}
        {errorsIn(item.id) > 0 && <span className="form-tab-errors">{errorsIn(item.id)}<span className="sr-only"> a corrigir</span></span>}
      </button>)}
    </div>

    <div hidden={page !== "main"}>
      <section aria-labelledby="addressMainTitle">
        <h3 id="addressMainTitle" className="customer-block-title">Endereço principal</h3>
        <AddressFields scope="main" value={value.main} onChange={changeOf("main")} errors={errorsOf("main")} municipalities={municipalities} isNew={isNew} withCoordinates />
      </section>
      <section aria-labelledby="addressBillingTitle" className="customer-block">
        <div className="customer-block-head">
          <h3 id="addressBillingTitle" className="customer-block-title">Cobrança</h3>
          {!value.billingSameAsMain && copyButton(() => changeOf("billing")(withoutPhone(value.main)))}
        </div>
        <label className="check-field"><input type="checkbox" checked={value.billingSameAsMain} onChange={(event) => { const { checked } = event.target; onChange((current) => ({ ...current, billingSameAsMain: checked })); onFixed("billing"); }} />Igual ao endereço principal</label>
        {!value.billingSameAsMain && <AddressFields scope="billing" value={value.billing} onChange={changeOf("billing")} errors={errorsOf("billing")} municipalities={municipalities} isNew={isNew} withPhone />}
      </section>
    </div>

    <div hidden={page !== "delivery"}>
      {value.deliveries.length === 0 && <p className="field-hint customer-delivery-empty">Sem endereço de entrega cadastrado, a entrega é no endereço principal.</p>}
      {value.deliveries.map((delivery, index) => (
        <section key={delivery.id} className="customer-delivery" aria-label={`Endereço de entrega ${index + 1}`}>
          <div className="customer-block-head">
            <h3 className="customer-block-title">{delivery.name.trim() || `Entrega ${index + 1}`}</h3>
            <div className="customer-delivery-actions">
              {copyButton(() => changeDelivery(delivery.id, withoutPhone(value.main)))}
              <button type="button" className="row-button is-danger" aria-label={`Remover ${delivery.name.trim() || `entrega ${index + 1}`}`} onClick={() => removeDelivery(delivery.id)}><Trash2 size={15} aria-hidden="true" /></button>
            </div>
          </div>
          {value.deliveries.length > 1 && <label className="customer-default-delivery">
            <input type="radio" name="defaultDelivery" checked={delivery.is_default} onChange={() => onChange((current) => ({ ...current, deliveries: current.deliveries.map((item) => ({ ...item, is_default: item.id === delivery.id })) }))} />
            Entrega padrão
          </label>}
          <div className="customer-grid customer-delivery-name">
            <FormField id={addressFieldId(delivery.id, "name")} label="Nome da propriedade/local" className="span-2">
              {(props) => <input {...props} autoComplete="off" maxLength={120} placeholder="Ex.: Fazenda Boa Vista" value={delivery.name} onChange={(event) => changeDelivery(delivery.id, { name: event.target.value })} />}
            </FormField>
            <FormField id={addressFieldId(delivery.id, "state_registration")} label="Inscrição estadual da propriedade" error={errorsOf(delivery.id).state_registration} className="span-2">
              {(props) => <input {...props} autoComplete="off" inputMode="numeric" maxLength={20} placeholder="Só se for diferente da principal" value={delivery.state_registration} onChange={(event) => changeDelivery(delivery.id, { state_registration: event.target.value })} />}
            </FormField>
            <FormField id={addressFieldId(delivery.id, "invoice_name")} label="Nome que sai na nota" error={errorsOf(delivery.id).invoice_name} className="customer-grid-full"
              hint={invoiceHint(suggestedInvoiceName(customerName, delivery.name), delivery.invoice_name)}>
              {(props) => <input {...props} autoComplete="off" maxLength={80} placeholder={suggestedInvoiceName(customerName, delivery.name) || "Ex.: Claudineia – Sítio 14 de Maio"} value={delivery.invoice_name} onChange={(event) => changeDelivery(delivery.id, { invoice_name: event.target.value })} />}
            </FormField>
          </div>
          <AddressFields scope={delivery.id} value={delivery} onChange={(change) => changeDelivery(delivery.id, change)} errors={errorsOf(delivery.id)} municipalities={municipalities} isNew={isNew} withCoordinates withPhone />
        </section>
      ))}
      <button type="button" className="secondary-button customer-add-delivery" onClick={() => addDelivery({})}><Plus size={16} aria-hidden="true" /> {value.deliveries.length ? "Mais endereços" : "Adicionar endereço de entrega"}</button>
    </div>
  </>;
}
