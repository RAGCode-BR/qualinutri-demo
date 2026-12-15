import { Plus, Trash2 } from "lucide-react";
import { formatPhoneInput, PHONE_MAX_LENGTH } from "../../../domain/contacts/brazilianPhone";
import { REFERENCE_KINDS, type CustomerReference, type CustomerReferences, type ReferenceField, type ReferenceFieldConfig, type ReferenceKind, type ReferenceProblem } from "../../../domain/customers/references";
import { formatMoneyInput, parseMoney } from "../../../domain/money/brazilianMoney";
import { FormField, type ControlProps } from "./FormField";

type Props = {
  value: CustomerReferences;
  onChange: (change: (current: CustomerReferences) => CustomerReferences) => void;
  problems: ReferenceProblem[];
  /** Campos corrigidos; sem a lista, a referência inteira deixa de ter erro. */
  onFixed: (id: string, fields?: string[]) => void;
  page: ReferenceKind;
  onPage: (page: ReferenceKind) => void;
};

export const referenceFieldId = (id: string, field: ReferenceField) => `customer-reference-${id}-${field}`;

function Control({ config, text, onText, ...props }: ControlProps & { config: ReferenceFieldConfig; text: string; onText: (text: string) => void }) {
  switch (config.type) {
    case "notes":
      return <textarea {...props} rows={2} maxLength={500} value={text} onChange={(event) => onText(event.target.value)} />;
    case "phone":
      return <input {...props} type="tel" inputMode="tel" autoComplete="off" placeholder="(00) 00000-0000" maxLength={PHONE_MAX_LENGTH} value={text} onChange={(event) => onText(formatPhoneInput(event.target.value))} />;
    case "days":
      return <input {...props} inputMode="numeric" autoComplete="off" maxLength={4} placeholder="Ex.: 10" value={text} onChange={(event) => onText(event.target.value.replace(/\D/g, ""))} />;
    case "money":
      return <input {...props} inputMode="decimal" autoComplete="off" maxLength={20} placeholder="0,00" value={text} onChange={(event) => onText(event.target.value)}
        onBlur={() => { const amount = parseMoney(text); if (amount !== null && formatMoneyInput(amount) !== text) onText(formatMoneyInput(amount)); }} />;
    default:
      return <input {...props} autoComplete="off" maxLength={120} value={text} onChange={(event) => onText(event.target.value)} />;
  }
}

export function ReferencesTab({ value, onChange, problems, onFixed, page, onPage }: Props) {
  const change = (kind: ReferenceKind, update: (list: CustomerReference[]) => CustomerReference[]) => onChange((current) => ({ ...current, [kind]: update(current[kind]) }));

  return <>
    <div className="form-subtabs" role="group" aria-label="Tipos de referência">
      {REFERENCE_KINDS.map((kind) => {
        const errors = problems.filter((problem) => problem.kind === kind.id).length;
        return <button key={kind.id} type="button" aria-pressed={page === kind.id} onClick={() => onPage(kind.id)}>
          {kind.label}{value[kind.id].length > 0 && ` (${value[kind.id].length})`}
          {errors > 0 && <span className="form-tab-errors">{errors}<span className="sr-only"> a corrigir</span></span>}
        </button>;
      })}
    </div>

    {REFERENCE_KINDS.map((kind) => (
      <div key={kind.id} hidden={page !== kind.id}>
        {value[kind.id].length === 0 && <p className="field-hint customer-delivery-empty">Nenhuma {kind.title.toLowerCase()} cadastrada.</p>}
        {value[kind.id].map((reference, index) => {
          const title = reference.name?.trim() || `${kind.title} ${index + 1}`;
          return (
            <section key={reference.id} className="customer-delivery" aria-label={`${kind.title} ${index + 1}`}>
              <div className="customer-block-head">
                <h3 className="customer-block-title">{title}</h3>
                <button type="button" className="row-button is-danger" aria-label={`Remover ${title}`} onClick={() => { change(kind.id, (list) => list.filter((item) => item.id !== reference.id)); onFixed(reference.id); }}><Trash2 size={15} aria-hidden="true" /></button>
              </div>
              <div className="customer-grid">
                {kind.fields.map((config, position) => (
                  <FormField
                    key={config.name}
                    id={referenceFieldId(reference.id, config.name)}
                    label={config.label}
                    required={position === 0}
                    error={problems.find((problem) => problem.id === reference.id && problem.field === config.name)?.message}
                    className={config.type === "notes" ? "customer-grid-full" : config.wide ? "span-2" : undefined}
                  >
                    {(props) => <Control {...props} config={config} text={reference[config.name] ?? ""} onText={(text) => {
                      change(kind.id, (list) => list.map((item) => item.id === reference.id ? { ...item, [config.name]: text } : item));
                      onFixed(reference.id, [config.name]);
                    }} />}
                  </FormField>
                ))}
              </div>
            </section>
          );
        })}
        <button type="button" className="secondary-button customer-add-delivery" onClick={() => change(kind.id, (list) => [...list, { id: crypto.randomUUID() }])}><Plus size={16} aria-hidden="true" /> Nova {kind.title.toLowerCase()}</button>
      </div>
    ))}
  </>;
}
