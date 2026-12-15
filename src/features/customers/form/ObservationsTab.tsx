import { DateInput } from "../../../components/DateInput";
import { NOTE_MAX_LENGTH, REMINDER_MAX_LENGTH, type CustomerObservations, type ObservationField } from "../../../domain/customers/observations";
import type { Customer } from "../../../services/customerService";
import { CustomerNotes } from "../CustomerNotes";
import { FormField } from "./FormField";

type Props = {
  value: CustomerObservations;
  onChange: (change: Partial<CustomerObservations>) => void;
  errors: Partial<Record<ObservationField, string>>;
  /** Ausente num cadastro novo, que ainda não tem histórico. */
  customer?: Customer;
  minDate: string;
};

export const observationFieldId = (field: ObservationField) => `customer-observation-${field}`;

export function ObservationsTab({ value, onChange, errors, customer, minDate }: Props) {
  const hasReminder = Boolean(value.reminder.trim());
  return <>
    <section aria-labelledby="notesTitle">
      <h3 id="notesTitle" className="customer-block-title">Observações</h3>
      <FormField id={observationFieldId("newNote")} label="Nova observação" hint="Ao salvar, entra no histórico com seu nome, a data e a hora, e não pode mais ser alterada. Só o administrador pode apagar.">
        {(props) => <textarea {...props} rows={3} maxLength={NOTE_MAX_LENGTH} value={value.newNote} onChange={(event) => onChange({ newNote: event.target.value })} />}
      </FormField>
      {customer && <div className="customer-notes-box"><CustomerNotes customer={customer} /></div>}
    </section>

    <section aria-labelledby="reminderTitle" className="customer-block">
      <h3 id="reminderTitle" className="customer-block-title">Lembrete</h3>
      <FormField id={observationFieldId("reminder")} label="Texto do lembrete" hint="Aparece para o vendedor ao escolher o cliente na venda e no topo da ficha.">
        {(props) => <textarea {...props} rows={2} maxLength={REMINDER_MAX_LENGTH} placeholder="Ex.: confirmar o telefone antes da entrega" value={value.reminder} onChange={(event) => onChange({ reminder: event.target.value })} />}
      </FormField>
      <div className="customer-grid customer-reminder-options">
        <label className="check-field"><input type="checkbox" disabled={!hasReminder} checked={value.reminderAlways} onChange={(event) => onChange({ reminderAlways: event.target.checked, reminderUntil: "" })} />Sempre ativo</label>
        <FormField id={observationFieldId("reminderUntil")} label="Válido até o dia" error={errors.reminderUntil}>
          {(props) => <DateInput {...props} min={minDate} disabled={!hasReminder || value.reminderAlways} value={value.reminderUntil} onChange={(reminderUntil) => onChange({ reminderUntil })} />}
        </FormField>
        <label className="check-field span-2"><input type="checkbox" disabled={!hasReminder} checked={value.reminderOnBoleto} onChange={(event) => onChange({ reminderOnBoleto: event.target.checked })} />Mostrar no boleto</label>
      </div>
    </section>

    <section aria-labelledby="integrationTitle" className="customer-block">
      <h3 id="integrationTitle" className="customer-block-title">Integração</h3>
      <div className="customer-grid">
        <FormField id={observationFieldId("integrationId")} label="ID de integração" className="span-2" hint="Código deste cliente em outro sistema, se houver.">
          {(props) => <input {...props} autoComplete="off" maxLength={60} value={value.integrationId} onChange={(event) => onChange({ integrationId: event.target.value })} />}
        </FormField>
      </div>
    </section>
  </>;
}
