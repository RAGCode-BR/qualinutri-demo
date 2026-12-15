import { Trash2 } from "lucide-react";
import { useState } from "react";
import { useAuth } from "../../app/AuthProvider";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { can } from "../../domain/access/permissions";
import { readNotes, type CustomerNote } from "../../domain/customers/observations";
import { deleteCustomerNote, type Customer } from "../../services/customerService";

const formatMoment = (value: string) => new Date(value).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });

/** Histórico de observações do cliente; no fim, o texto que veio do cadastro antigo. O administrador pode apagar uma anotação. */
export function CustomerNotes({ customer }: { customer: Customer }) {
  const { profile } = useAuth();
  const [notes, setNotes] = useState(() => readNotes(customer.notes_history));
  const [removing, setRemoving] = useState<CustomerNote | null>(null);
  const canDelete = can(profile, "customers.deleteNotes");
  const legacy = customer.notes?.trim();

  async function remove(note: CustomerNote) {
    await deleteCustomerNote(customer.id, note.id);
    setNotes((current) => current.filter((item) => item.id !== note.id));
    setRemoving(null);
  }

  if (!notes.length && !legacy) return <p className="muted">Nenhuma observação registrada.</p>;
  return <>
    <ul className="customer-notes">
      {notes.map((note) => <li key={note.id}>
        <div className="customer-note-head">
          <span><strong>{note.author}</strong> · <time dateTime={note.at}>{formatMoment(note.at)}</time></span>
          {canDelete && <button type="button" className="row-button is-danger" aria-label={`Apagar observação de ${note.author}, ${formatMoment(note.at)}`} onClick={() => setRemoving(note)}><Trash2 size={14} aria-hidden="true" /></button>}
        </div>
        <p>{note.text}</p>
      </li>)}
      {legacy && <li><div className="customer-note-head"><strong>Cadastro antigo</strong></div><p>{legacy}</p></li>}
    </ul>
    {removing && <ConfirmDialog
      title="Apagar esta observação?"
      description={<>De {removing.author}, {formatMoment(removing.at)}: “{removing.text.length > 120 ? `${removing.text.slice(0, 120)}…` : removing.text}”. Ela sai do histórico na hora e não dá para desfazer.</>}
      confirmLabel="Apagar observação"
      danger
      onConfirm={() => remove(removing)}
      onClose={() => setRemoving(null)}
    />}
  </>;
}

export function CustomerReminder({ text }: { text: string }) {
  return <p className="customer-reminder" role="status"><strong>Lembrete:</strong> {text}</p>;
}
