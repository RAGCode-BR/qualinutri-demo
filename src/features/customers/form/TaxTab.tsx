import { useEffect, useState } from "react";
import { Select, type SelectOption } from "../../../components/Select";
import {
  GOVERNMENT_ENTITIES, ICMS_RELIEF_REASONS, ISS_LIABILITY, ISS_WITHHOLDING, ISS_WITHHOLDING_AGENT, YES_NO,
  type CustomerTax, type TaxField,
} from "../../../domain/customers/tax";
import { formatCnae, loadCnae, type CnaeList } from "../../../domain/tax/cnae";
import { FormField } from "./FormField";

type Props = {
  value: CustomerTax;
  onChange: (change: Partial<CustomerTax>) => void;
  errors: Partial<Record<TaxField, string>>;
  /** E-mail da aba Identificação, usado quando não há um só para a nota. */
  mainEmail: string;
};

type FieldOptions = { className?: string; hint?: string; placeholder?: string; disabled?: boolean; inputMode?: "numeric" | "decimal" | "email"; maxLength?: number };

export const taxFieldId = (field: TaxField) => `customer-tax-${field}`;

const NOT_INFORMED: SelectOption = { value: "", label: "Não informado" };

export function TaxTab({ value, onChange, errors, mainEmail }: Props) {
  const [activities, setActivities] = useState<CnaeList | null>(null);
  useEffect(() => { loadCnae().then(setActivities).catch(() => undefined); }, []);

  const text = (name: TaxField, label: string, { className, hint, placeholder, inputMode, maxLength = 60 }: FieldOptions = {}) => (
    <FormField id={taxFieldId(name)} label={label} error={errors[name]} hint={hint} className={className}>
      {(props) => <input {...props} autoComplete="off" inputMode={inputMode} maxLength={maxLength} placeholder={placeholder} value={value[name]} onChange={(event) => onChange({ [name]: event.target.value })} />}
    </FormField>
  );
  const select = (name: TaxField, label: string, options: SelectOption[], { className, hint, disabled }: FieldOptions = {}) => (
    <FormField id={taxFieldId(name)} label={label} error={errors[name]} hint={hint} className={className}>
      {({ id, "aria-describedby": describedBy }) => <Select id={id} aria-describedby={describedBy} disabled={disabled} value={disabled ? "" : value[name]} onChange={(next) => onChange({ [name]: next })} options={[NOT_INFORMED, ...options]} />}
    </FormField>
  );

  const known = activities?.some(([code]) => code === value.cnae);
  const withholds = value.iss_withholding === "1";

  return <>
    <section aria-labelledby="taxActivityTitle">
      <h3 id="taxActivityTitle" className="customer-block-title">Atividade principal</h3>
      <div className="customer-grid">
        {activities ? (
          <FormField id={taxFieldId("cnae")} label="CNAE principal" error={errors.cnae} hint="Busque pelo nome da atividade ou pelo código, como 0151-2/01." className="span-2">
            {({ id, "aria-describedby": describedBy }) => <Select id={id} aria-describedby={describedBy} value={value.cnae} onChange={(cnae) => onChange({ cnae, cnae_description: activities.find(([code]) => code === cnae)?.[1] ?? "" })} options={[
              NOT_INFORMED,
              // Código que saiu da lista do IBGE continua visível até ser trocado.
              ...(value.cnae && !known ? [{ value: value.cnae, label: [formatCnae(value.cnae), value.cnae_description].filter(Boolean).join(" · ") }] : []),
              ...activities.map(([code, description]) => ({ value: code, label: `${formatCnae(code)} · ${description}` })),
            ]} />}
          </FormField>
        ) : text("cnae", "CNAE principal", { className: "span-2", inputMode: "numeric", maxLength: 10, placeholder: "Só o código, com 7 números" })}
        {text("mva_margin", "Margem MVA (%)", { inputMode: "decimal", maxLength: 9, placeholder: "Ex.: 35,50" })}
        {text("average_tax_load", "Carga média (%)", { inputMode: "decimal", maxLength: 9, placeholder: "Ex.: 7,5" })}
      </div>
    </section>

    <section aria-labelledby="taxInvoiceTitle" className="customer-block">
      <h3 id="taxInvoiceTitle" className="customer-block-title">Nota fiscal (NF-e)</h3>
      <div className="customer-grid">
        {text("fiscal_email", "E-mail fiscal (NF-e)", { className: "span-2", inputMode: "email", maxLength: 200, hint: value.fiscal_email.trim() ? undefined : mainEmail.trim() ? `Em branco, vale o e-mail principal: ${mainEmail.trim()}` : "Em branco, vale o e-mail principal do cadastro." })}
        {text("suframa", "Inscrição Suframa", { inputMode: "numeric", maxLength: 12 })}
        {text("municipal_registration", "Inscrição municipal", { maxLength: 20 })}
        {select("icms_relief_reason", "Motivo da desoneração do ICMS", ICMS_RELIEF_REASONS, { className: "span-2" })}
        {select("simples", "Optante pelo Simples", YES_NO)}
        {select("xml_download", "Autorizado a baixar XML", YES_NO)}
      </div>
    </section>

    <section aria-labelledby="taxServiceTitle" className="customer-block">
      <h3 id="taxServiceTitle" className="customer-block-title">Serviços e transporte</h3>
      <div className="customer-grid">
        {select("iss_withholding", "Retenção de ISS", ISS_WITHHOLDING)}
        {select("iss_withholding_agent", "Responsável pela retenção", ISS_WITHHOLDING_AGENT, { disabled: !withholds, hint: withholds ? undefined : "Só quando há retenção." })}
        {select("iss_liability", "Exigibilidade do ISS", ISS_LIABILITY, { className: "span-2" })}
        {text("cfps", "CFPS (cód. fiscal de prestação de serviço)", { className: "span-2", inputMode: "numeric", maxLength: 6, hint: "Só para prefeituras que usam este código." })}
        {text("rntrc", "RNTRC (ANTT)", { className: "span-2", inputMode: "numeric", maxLength: 12, hint: "Registro de transportador." })}
      </div>
    </section>

    <section aria-labelledby="taxClassTitle" className="customer-block">
      <h3 id="taxClassTitle" className="customer-block-title">Classificação fiscal</h3>
      <div className="customer-grid">
        {select("government_entity", "Tipo de ente fiscal", GOVERNMENT_ENTITIES, { className: "span-2", hint: "Só para órgãos públicos. Nos demais, deixe sem informar." })}
      </div>
    </section>
  </>;
}
