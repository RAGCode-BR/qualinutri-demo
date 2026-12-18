import { beforeEach, expect, test, vi } from "vitest";
import { activeReminder, observationColumns, observationProblems, IMPORT_NOTE, readNotes, saleNotes, toObservations, type CustomerObservations } from "../../src/domain/customers/observations";
import { installMemoryStorage } from "../demo/memoryStorage";

const day = "2026-12-14";
const empty = toObservations(undefined);
const until = (reminderUntil: string): CustomerObservations => ({ ...empty, reminder: "Só à vista", reminderAlways: false, reminderUntil });

beforeEach(() => { installMemoryStorage(); vi.resetModules(); });

test("lembrete vale sempre ou até o dia informado, inclusive", () => {
  expect(activeReminder({}, day)).toBeNull();
  expect(activeReminder(observationColumns({ ...empty, reminder: " Só à vista " }), day)).toBe("Só à vista");
  expect(activeReminder(observationColumns(until(day)), day)).toBe("Só à vista");
  expect(activeReminder(observationColumns(until("2026-12-13")), day)).toBeNull();
});

test("lembrete sem validade é recusado; vencido já gravado não trava o cadastro", () => {
  expect(observationProblems(empty, null, day)).toEqual([]);
  expect(observationProblems(until(""), null, day)).toHaveLength(1);
  expect(observationProblems(until("2026-12-13"), null, day)).toHaveLength(1);
  expect(observationProblems(until("2026-12-13"), until("2026-12-13"), day)).toEqual([]);
  expect(observationColumns({ ...until(day), reminder: "", reminderOnBoleto: true })).toMatchObject({ reminder: null, reminder_always: true, reminder_until: null, reminder_on_boleto: false });
});

test("observações só se acumulam, com autor e data; salvar sem a aba não apaga", async () => {
  const service = await import("../../src/demo/services/customerService");
  const created = await service.createCustomer({ legalName: "Cliente Observado", observations: { ...empty, newNote: "Primeira" } });
  await service.updateCustomer(created.id, { legalName: "Cliente Observado", observations: { ...empty, newNote: "Segunda", reminder: "Ligar antes" } }, created);
  const saved = await service.updateCustomer(created.id, { legalName: "Cliente Observado" }, created);
  const notes = readNotes(saved.notes_history);
  expect(notes.map((note) => note.text)).toEqual(["Segunda", "Primeira"]);
  expect(notes[0].author).toBe("Usuário Demonstração");
  expect(Number.isNaN(Date.parse(notes[0].at))).toBe(false);
  expect(saved).toMatchObject({ note_entry: null, reminder: "Ligar antes" });
});

test("cliente gravado antes da aba aceita a primeira observação", async () => {
  const service = await import("../../src/demo/services/customerService");
  const { db } = await import("../../src/demo/store/db");
  const created = await service.createCustomer({ legalName: "Cliente Antigo" });
  db.write((tables) => { delete (tables.customers.find((row) => row.id === created.id) as Record<string, unknown>).notes_history; });
  expect(readNotes((await service.getCustomer(created.id)).notes_history)).toEqual([]);
  const saved = await service.updateCustomer(created.id, { legalName: "Cliente Antigo", observations: { ...empty, newNote: "Oi" } }, created);
  expect(readNotes(saved.notes_history)).toHaveLength(1);
});

test("só o administrador apaga uma observação, e só aquela", async () => {
  const service = await import("../../src/demo/services/customerService");
  const { setDemoRole } = await import("../../src/demo/app/session");
  const created = await service.createCustomer({ legalName: "Cliente Apagar", observations: { ...empty, newNote: "Errada" } });
  const two = await service.updateCustomer(created.id, { legalName: "Cliente Apagar", observations: { ...empty, newNote: "Certa" } }, created);
  const wrong = readNotes(two.notes_history)[1];
  setDemoRole("comercial");
  await expect(service.deleteCustomerNote(created.id, wrong.id)).rejects.toThrow("não tem permissão");
  setDemoRole("administrador");
  await service.deleteCustomerNote(created.id, wrong.id);
  expect(readNotes((await service.getCustomer(created.id)).notes_history).map((note) => note.text)).toEqual(["Certa"]);
  await expect(service.deleteCustomerNote(created.id, wrong.id)).rejects.toThrow("já foi apagada");
});

test("na venda aparecem as observações escritas, da mais nova à mais antiga, sem o aviso da importação", () => {
  const history = [{ id: "1", at: "2026-12-01T12:00:00Z", author: "Ana", text: "Só até R$ 500" }, { id: "2", at: "2026-12-10T12:00:00Z", author: "Bia", text: "Somente à vista" }];
  expect(saleNotes({ notes_history: history, notes: " Paga todo mês " }).map((note) => [note.author, note.text])).toEqual([["Bia", "Somente à vista"], ["Ana", "Só até R$ 500"], ["Cadastro antigo", "Paga todo mês"]]);
  expect(saleNotes({ notes: IMPORT_NOTE })).toEqual([]);
  expect(saleNotes({})).toEqual([]);
});
