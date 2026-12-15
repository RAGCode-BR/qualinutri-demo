import { DateInput } from "../../../components/DateInput";
import { Select } from "../../../components/Select";
import { BRAZILIAN_STATES } from "../../../domain/address/brazilianAddress";
import { formatPhoneInput, PHONE_MAX_LENGTH } from "../../../domain/contacts/brazilianPhone";
import { hasSpouse, HOUSING_TYPES, MARITAL_STATUSES, SEXES, spouseFilled, type CustomerPersonal, type PersonalField } from "../../../domain/customers/personal";
import { formatDocumentInput } from "../../../domain/documents/brazilianDocument";
import { formatMoneyInput, parseMoney } from "../../../domain/money/brazilianMoney";
import { FormField } from "./FormField";

type Props = {
  value: CustomerPersonal;
  onChange: (change: Partial<CustomerPersonal>) => void;
  errors: Partial<Record<PersonalField, string>>;
  /** Data de nascimento como veio do cadastro antigo. */
  legacyBirthDate: string | null;
  maxDate: string;
};

type FieldOptions = { className?: string; hint?: string; placeholder?: string; disabled?: boolean };

export const personalFieldId = (field: PersonalField) => `customer-personal-${field}`;

const CPF_LENGTH = 14;

export function PersonalTab({ value, onChange, errors, legacyBirthDate, maxDate }: Props) {
  const spouse = hasSpouse(value);

  const wrap = (name: PersonalField, label: string, options: FieldOptions, control: Parameters<typeof FormField>[0]["children"]) => (
    <FormField id={personalFieldId(name)} label={label} error={errors[name]} hint={options.hint} className={options.className}>{control}</FormField>
  );
  const text = (name: PersonalField, label: string, options: FieldOptions = {}, maxLength = 120) => wrap(name, label, options, (props) => (
    <input {...props} autoComplete="off" maxLength={maxLength} placeholder={options.placeholder} value={value[name]} onChange={(event) => onChange({ [name]: event.target.value })} />
  ));
  const date = (name: PersonalField, label: string, options: FieldOptions = {}) => wrap(name, label, options, (props) => (
    <DateInput {...props} max={maxDate} value={value[name]} onChange={(next) => onChange({ [name]: next })} />
  ));
  const phone = (name: PersonalField, label: string) => wrap(name, label, {}, (props) => (
    <input {...props} type="tel" inputMode="tel" autoComplete="off" placeholder="(00) 00000-0000" maxLength={PHONE_MAX_LENGTH} value={value[name]} onChange={(event) => onChange({ [name]: formatPhoneInput(event.target.value) })} />
  ));
  const money = (name: PersonalField, label: string, options: FieldOptions = {}) => wrap(name, label, options, (props) => (
    <input {...props} inputMode="decimal" autoComplete="off" maxLength={20} placeholder="0,00" disabled={options.disabled} value={options.disabled ? "" : value[name]}
      onChange={(event) => onChange({ [name]: event.target.value })}
      onBlur={() => { const amount = parseMoney(value[name]); if (amount !== null && formatMoneyInput(amount) !== value[name]) onChange({ [name]: formatMoneyInput(amount) }); }} />
  ));
  const select = (name: PersonalField, label: string, list: readonly { value: string; label: string }[], options: FieldOptions = {}) => wrap(name, label, options, ({ id, "aria-describedby": describedBy }) => (
    <Select id={id} aria-describedby={describedBy} value={value[name]} onChange={(next) => onChange({ [name]: next })} options={[{ value: "", label: "Não informado" }, ...list]} />
  ));

  return <>
    <section aria-labelledby="personalTitle">
      <h3 id="personalTitle" className="customer-block-title">Dados pessoais</h3>
      <div className="customer-grid">
        {text("birthplace", "Naturalidade", { className: "span-2", placeholder: "Cidade onde nasceu" })}
        {select("birth_state", "UF", BRAZILIAN_STATES.map((state) => ({ value: state, label: state })))}
        {select("sex", "Sexo", SEXES)}
        {select("marital_status", "Estado civil", MARITAL_STATUSES, {
          className: "span-2",
          hint: spouse ? "Preencha os dados do cônjuge no fim desta aba." : spouseFilled(value) ? "Os dados do cônjuge serão apagados ao salvar." : undefined,
        })}
        {date("birth_date", "Data de nascimento", { className: "span-2", hint: legacyBirthDate && !value.birth_date ? `No cadastro antigo: ${legacyBirthDate}` : undefined })}
        {text("father_name", "Nome do pai", { className: "span-2" }, 200)}
        {text("mother_name", "Nome da mãe", { className: "span-2" }, 200)}
      </div>
    </section>

    <section aria-labelledby="personalWorkTitle" className="customer-block">
      <h3 id="personalWorkTitle" className="customer-block-title">Trabalho e renda</h3>
      <div className="customer-grid">
        {text("employer", "Local de trabalho", { className: "span-2" })}
        {text("employer_address", "Endereço do local de trabalho", { className: "span-2" }, 200)}
        {phone("employer_phone", "Telefone do trabalho")}
        {date("hired_on", "Data de admissão")}
        {text("occupation", "Cargo/profissão", { placeholder: "Ex.: Sitiante" })}
        {money("income", "Renda mensal (R$)")}
      </div>
    </section>

    <section aria-labelledby="personalHomeTitle" className="customer-block">
      <h3 id="personalHomeTitle" className="customer-block-title">Moradia e patrimônio</h3>
      <div className="customer-grid">
        {select("housing", "Tipo de moradia", HOUSING_TYPES)}
        {money("rent", "Valor do aluguel (R$)", { disabled: value.housing !== "alugada", hint: value.housing !== "alugada" ? "Só para moradia alugada." : undefined })}
        {text("residence_time", "Tempo de residência", { placeholder: "Ex.: 5 anos" }, 40)}
        {money("assets", "Patrimônio (R$)")}
      </div>
    </section>

    {spouse && <section aria-labelledby="personalSpouseTitle" className="customer-block">
      <h3 id="personalSpouseTitle" className="customer-block-title">Cônjuge</h3>
      <div className="customer-grid">
        {text("spouse_name", "Nome do cônjuge", { className: "span-2" }, 200)}
        {date("spouse_birth_date", "Data de nascimento")}
        {wrap("spouse_cpf", "CPF", {}, (props) => <input {...props} inputMode="numeric" autoComplete="off" maxLength={CPF_LENGTH} placeholder="000.000.000-00" value={value.spouse_cpf} onChange={(event) => onChange({ spouse_cpf: formatDocumentInput(event.target.value) })} />)}
        {text("spouse_rg", "RG", {}, 30)}
        {text("spouse_birthplace", "Naturalidade")}
        {text("spouse_employer", "Local de trabalho", { className: "span-2" })}
        {phone("spouse_employer_phone", "Telefone do trabalho")}
        {money("spouse_income", "Renda mensal (R$)")}
        {text("spouse_occupation", "Profissão", { className: "span-2" })}
        {text("spouse_father_name", "Nome do pai", { className: "span-2" }, 200)}
        {text("spouse_mother_name", "Nome da mãe", { className: "span-2" }, 200)}
      </div>
    </section>}
  </>;
}
