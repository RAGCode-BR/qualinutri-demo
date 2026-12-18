import type { Json } from "../../types/database.types";
import { isRealDate } from "./identification";

/** Regras da aba "Observações" do cadastro de clientes, iguais na tela e nos serviços. */

/** Anotação do histórico: quem escreveu e quando são gravados pelo sistema, e ela não muda depois. */
export type CustomerNote = { id: string; at: string; author: string; text: string };

export const NOTE_MAX_LENGTH = 4000;
export const REMINDER_MAX_LENGTH = 500;

export type CustomerObservations = {
  /** Anotação a acrescentar ao histórico. */
  newNote: string;
  reminder: string;
  reminderAlways: boolean;
  reminderUntil: string;
  reminderOnBoleto: boolean;
  integrationId: string;
};
export type ObservationField = keyof CustomerObservations;
export type ObservationProblem = { block: "observations"; field: ObservationField; message: string };

/** Cadastros de antes desta aba não têm estas colunas. */
export type ObservationRow = { reminder?: string | null; reminder_always?: boolean; reminder_until?: string | null; reminder_on_boleto?: boolean; integration_id?: string | null };

export function toObservations(row: ObservationRow | undefined): CustomerObservations {
  return {
    newNote: "",
    reminder: row?.reminder ?? "",
    reminderAlways: row?.reminder_always ?? true,
    reminderUntil: row?.reminder_until ?? "",
    reminderOnBoleto: row?.reminder_on_boleto ?? false,
    integrationId: row?.integration_id ?? "",
  };
}

export function observationProblems(value: CustomerObservations, previous: CustomerObservations | null, today: string): ObservationProblem[] {
  if (!value.reminder.trim() || value.reminderAlways) return [];
  const problem = (message: string): ObservationProblem[] => [{ block: "observations", field: "reminderUntil", message }];
  if (!value.reminderUntil) return problem("Informe até que dia vale ou marque “Sempre ativo”.");
  // Lembrete vencido continua gravado; a data só é conferida quando muda.
  const touched = !previous || previous.reminderAlways || previous.reminderUntil !== value.reminderUntil;
  return touched && (!isRealDate(value.reminderUntil) || value.reminderUntil < today) ? problem("Informe uma data válida, de hoje em diante.") : [];
}

/** Colunas da tabela customers. `note_entry` só leva a anotação: o banco a põe no histórico com autor e data. */
export function observationColumns(value: CustomerObservations) {
  const reminder = value.reminder.trim() || null;
  return {
    note_entry: value.newNote.trim() || null,
    reminder,
    reminder_always: !reminder || value.reminderAlways,
    reminder_until: reminder && !value.reminderAlways ? value.reminderUntil : null,
    reminder_on_boleto: Boolean(reminder) && value.reminderOnBoleto,
    integration_id: value.integrationId.trim() || null,
  };
}

/** Lembrete que vale hoje, para avisar quem abre a ficha ou faz a venda. */
export function activeReminder(row: ObservationRow, today: string): string | null {
  const text = row.reminder?.trim();
  if (!text) return null;
  return (row.reminder_always ?? true) || (row.reminder_until ?? "") >= today ? text : null;
}

/** Texto posto em todo cliente importado; não é uma observação escrita por alguém. */
export const IMPORT_NOTE = "Situação cadastral e crédito não conferidos.";

export type SaleNote = Omit<CustomerNote, "at"> & { at: string | null };

/** O que a equipe escreveu sobre o cliente, para quem está vendendo: do mais novo ao mais antigo, com o texto do cadastro antigo no fim. */
export function saleNotes(row: { notes_history?: Json | null; notes?: string | null }): SaleNote[] {
  const legacy = row.notes?.trim();
  return [...readNotes(row.notes_history), ...(legacy && legacy !== IMPORT_NOTE ? [{ id: "legacy", at: null, author: "Cadastro antigo", text: legacy }] : [])];
}

/** Histórico, da anotação mais nova para a mais antiga. */
export function readNotes(value: Json | null | undefined): CustomerNote[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => item && typeof item === "object" && !Array.isArray(item)
    ? [{ id: String(item.id ?? item.at), at: String(item.at ?? ""), author: String(item.author ?? "") || "Sem autor", text: String(item.text ?? "") }] : []).reverse();
}
