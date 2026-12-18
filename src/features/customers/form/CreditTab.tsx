import { useEffect, useState } from "react";
import { DateInput } from "../../../components/DateInput";
import { Select, type SelectOption } from "../../../components/Select";
import { CREDIT_CONCEPTS, limitChanged, nextReview, type CreditField, type CustomerCredit } from "../../../domain/customers/credit";
import type { LimitSuggestion } from "../../../domain/customers/creditLimit";
import { formatMoneyInput, parseMoney } from "../../../domain/money/brazilianMoney";
import { listCustomers, type CustomerSummary } from "../../../services/customerService";
import { CustomerPositionFacts, SaleReleaseBox } from "../CustomerCredit";
import { LimitHistory, LimitSuggestionCard } from "../LimitSuggestion";
import { FormField } from "./FormField";

type Props = {
  value: CustomerCredit;
  onChange: (change: Partial<CustomerCredit>) => void;
  errors: Partial<Record<CreditField, string>>;
  /** Ausente num cadastro novo, que ainda não tem vendas. */
  customerId?: string;
  maxDate: string;
  /** Como está gravado, para saber se o limite mudou. */
  saved: CustomerCredit;
  suggestion: LimitSuggestion;
};

type TextField = { [Key in CreditField]: CustomerCredit[Key] extends string ? Key : never }[CreditField];
type FlagField = Exclude<CreditField, TextField>;
type FieldOptions = { className?: string; hint?: string; placeholder?: string; disabled?: boolean; inputMode?: "numeric" | "decimal"; maxLength?: number };

export const creditFieldId = (field: CreditField) => `customer-credit-${field}`;

const NOT_INFORMED: SelectOption = { value: "", label: "Não informado" };
const formatDate = (value: string) => value.split("-").reverse().join("/");

export function CreditTab({ value, onChange, errors, customerId, maxDate, saved, suggestion }: Props) {
  const [customers, setCustomers] = useState<CustomerSummary[]>([]);
  useEffect(() => { listCustomers(true).then(setCustomers).catch(() => undefined); }, []);

  const text = (name: TextField, label: string, { className, hint, placeholder, disabled, inputMode = "decimal", maxLength = 9 }: FieldOptions = {}) => (
    <FormField id={creditFieldId(name)} label={label} error={errors[name]} hint={hint} className={className}>
      {(props) => <input {...props} autoComplete="off" inputMode={inputMode} maxLength={maxLength} placeholder={placeholder} disabled={disabled} value={disabled ? "" : value[name]} onChange={(event) => onChange({ [name]: event.target.value })} />}
    </FormField>
  );
  const select = (name: TextField, label: string, options: SelectOption[], { className, hint, disabled }: FieldOptions = {}) => (
    <FormField id={creditFieldId(name)} label={label} error={errors[name]} hint={hint} className={className}>
      {({ id, "aria-describedby": describedBy }) => <Select id={id} aria-describedby={describedBy} disabled={disabled} value={disabled ? "" : value[name]} onChange={(next) => onChange({ [name]: next })} options={options} />}
    </FormField>
  );
  const flag = (name: FlagField, label: string) => (
    <label className="check-field span-2"><input type="checkbox" checked={value[name]} onChange={(event) => onChange({ [name]: event.target.checked })} />{label}</label>
  );
  /** Outro cliente do cadastro; o inativo só aparece se já for o escolhido. */
  const customerOptions = (chosen: string): SelectOption[] => [
    { value: "", label: "Nenhum" },
    ...customers.filter((item) => item.id !== customerId && (item.active || item.id === chosen))
      .map((item) => ({ value: item.id, label: [item.legal_name, item.code].filter(Boolean).join(" · ") + (item.active ? "" : " (inativo)") })),
  ];
  const review = nextReview(value.reviewed_on);
  // Definir o limite é fazer a análise: a data do recadastro acompanha, se ninguém a trocou à mão.
  const setLimit = (limit: string) => onChange({ limit, ...((!value.reviewed_on || value.reviewed_on === saved.reviewed_on) && limit.trim() && { reviewed_on: maxDate }) });
  const changed = Boolean(value.limit.trim()) && limitChanged(value, saved);
  const differs = changed && suggestion.amount !== null && parseMoney(value.limit) !== suggestion.amount;

  return <>
    {customerId && <section aria-labelledby="creditPositionTitle" className="credit-position">
      <h3 id="creditPositionTitle" className="customer-block-title">Posição do cliente</h3>
      <CustomerPositionFacts customerId={customerId} />
    </section>}

    <section aria-labelledby="limitTitle" className={customerId ? "customer-block" : undefined}>
      <h3 id="limitTitle" className="customer-block-title">Limite sugerido</h3>
      <p className="field-hint">Calculado com a renda, a moradia e as referências das outras abas, estes valores e o histórico de pagamento.</p>
      <div className="customer-grid credit-options">
        {text("annual_income", "Renda anual no imposto de renda (R$)", { className: "span-2", maxLength: 18, hint: "Preenchida, vale no lugar da renda mensal informada." })}
        {text("land_value", "Valor das terras (R$)", { maxLength: 18 })}
        {text("cattle_value", "Valor do gado (R$)", { maxLength: 18 })}
      </div>
      <LimitSuggestionCard suggestion={suggestion} onUse={(amount) => setLimit(formatMoneyInput(amount))} />
    </section>

    <section aria-labelledby="creditTitle" className="customer-block">
      <h3 id="creditTitle" className="customer-block-title">Crédito</h3>
      <div className="customer-grid">
        <FormField id={creditFieldId("limit")} label="Limite de crédito (R$)" error={errors.limit} hint="Em branco, o limite não é conferido.">
          {(props) => <input {...props} autoComplete="off" inputMode="decimal" maxLength={16} placeholder="Ex.: 3.000,00" value={value.limit} onChange={(event) => setLimit(event.target.value)} />}
        </FormField>
        {select("concept", "Conceito", [NOT_INFORMED, ...CREDIT_CONCEPTS], { hint: "“Ruim” e “Bloqueado” travam a venda. Com parcela vencida, vira “Em atraso” sozinho até o pagamento." })}
        <FormField id={creditFieldId("reviewed_on")} label="Data do recadastro" error={errors.reviewed_on} hint={review ? (review <= maxDate ? `Reavaliação vencida desde ${formatDate(review)}.` : `Reavaliar em ${formatDate(review)}.`) : "A reavaliação é a cada 90 dias."}>
          {(props) => <DateInput {...props} max={maxDate} value={value.reviewed_on} onChange={(reviewed_on) => onChange({ reviewed_on })} />}
        </FormField>
        {changed && <FormField id={creditFieldId("limit_reason")} label="Motivo do limite" required={differs} error={errors.limit_reason} className="customer-grid-full" hint={differs ? "Obrigatório: o valor é diferente do sugerido. Fica registrado com seu nome." : "Opcional. Fica registrado com seu nome."}>
          {(props) => <input {...props} autoComplete="off" maxLength={300} value={value.limit_reason} onChange={(event) => onChange({ limit_reason: event.target.value })} />}
        </FormField>}
        {select("guarantor_id", "Cliente avalista", customerOptions(value.guarantor_id), { className: "span-2" })}
      </div>
      {customerId && <LimitHistory customerId={customerId} />}
    </section>

    <section aria-labelledby="creditBlockTitle" className="customer-block">
      <h3 id="creditBlockTitle" className="customer-block-title">Travas da venda</h3>
      <p className="field-hint">A venda é bloqueada por parcela em atraso ou limite ultrapassado, o que ocorrer primeiro.</p>
      <div className="customer-grid credit-options">
        {flag("cash_only", "Vender somente à vista")}
        {flag("skip_overdue", "Não verificar parcelas em atraso")}
        {flag("always_released", "Venda liberada: passa sem nenhuma trava")}
        {text("block_days", "Dias de tolerância no atraso", { className: "span-2", inputMode: "numeric", maxLength: 3, disabled: value.skip_overdue, hint: "Em branco, bloqueia a partir do primeiro dia de atraso." })}
        {customerId && <div className="span-2"><SaleReleaseBox customerId={customerId} /></div>}
      </div>
    </section>
  </>;
}
