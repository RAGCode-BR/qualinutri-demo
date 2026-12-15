import { beforeEach, expect, test, vi } from "vitest";
import { currentPhoto, FILE_MAX_BYTES, fileChanges, fileKind, fileProblem, hasFileChanges, type FileDraft } from "../../src/domain/customers/files";
import { installMemoryStorage } from "../demo/memoryStorage";

beforeEach(() => { installMemoryStorage(); vi.resetModules(); vi.unstubAllGlobals(); });

const jpg = (name: string) => new File(["x"], name, { type: "image/jpeg" });
const pdf = (name: string) => new File(["x"], name, { type: "application/pdf" });
const draft = (id: string, extra: Partial<FileDraft> = {}): FileDraft => ({ id, name: `${id}.jpg`, type: "image/jpeg", kind: "photo", description: "", ...extra });

test("anexos antigos, sem divisão, caem em Documentos ou PDF", () => {
  expect(fileKind({ type: "application/pdf" })).toBe("pdf");
  expect(fileKind({ type: "audio/ogg" })).toBe("document");
  expect(fileKind({ kind: "signature", type: "image/jpeg" })).toBe("signature");
});

test("cada divisão aceita só o seu tipo de arquivo", () => {
  expect(fileProblem("photo", jpg("a.jpg"))).toBe("");
  expect(fileProblem("pdf", pdf("a.pdf"))).toBe("");
  expect(fileProblem("pdf", jpg("a.jpg"))).toContain("não é um PDF");
  expect(fileProblem("signature", pdf("a.pdf"))).toContain("divisão PDF");
  expect(fileProblem("photo", { name: "a.heic", type: "image/heic", size: 1 })).toContain("JPG");
  expect(fileProblem("photo", { name: "a.svg", type: "image/svg+xml", size: 1 })).toContain("JPG");
  expect(fileProblem("photo", { name: "a.jpg", type: "image/jpeg", size: 0 })).toContain("vazio");
  expect(fileProblem("pdf", { name: "a.pdf", type: "application/pdf", size: FILE_MAX_BYTES + 1 })).toContain("20 MB");
});

test("a foto da ficha é a mais nova", () => {
  expect(currentPhoto([draft("velha"), draft("nova"), draft("rg", { kind: "document" })])?.id).toBe("nova");
  expect(currentPhoto([])).toBeUndefined();
});

test("só as diferenças vão para a pasta", () => {
  const saved = [draft("a"), draft("b"), draft("c")];
  expect(hasFileChanges(fileChanges(saved, saved))).toBe(false);
  const file = jpg("d.jpg");
  expect(fileChanges(saved, [draft("a"), draft("b", { description: "Fazenda" }), draft("d", { file, description: "Nova" })]))
    .toEqual({ added: [{ file, kind: "photo", description: "Nova" }], described: { b: "Fazenda" }, removed: ["c"] });
});

test("guarda, descreve e exclui; mantém o que outra tela anexou; só administrador exclui", async () => {
  const { setDemoRole } = await import("../../src/demo/app/session");
  const { addCustomerDocuments, listCustomerDocuments, saveCustomerFiles } = await import("../../src/demo/services/customerDocumentService");
  const { loadEvidence } = await import("../../src/demo/checklist/evidence");
  const [photo] = await saveCustomerFiles("c1", { added: [{ file: jpg("foto.jpg"), kind: "photo", description: "  Na sede " }], described: {}, removed: [] });
  expect(photo).toMatchObject({ kind: "photo", description: "Na sede", addedBy: "Usuário Demonstração" });
  await addCustomerDocuments("c1", [pdf("ficha.pdf")]);
  const after = await saveCustomerFiles("c1", { added: [], described: { [photo.id]: "Na fazenda" }, removed: [] });
  expect(after.map((file) => [file.kind, file.description])).toEqual([["photo", "Na fazenda"], ["pdf", ""]]);

  setDemoRole("comercial");
  await expect(saveCustomerFiles("c1", { added: [], described: {}, removed: [photo.id] })).rejects.toThrow("permissão");
  setDemoRole("administrador");
  await saveCustomerFiles("c1", { added: [], described: {}, removed: [photo.id] });
  expect(listCustomerDocuments("c1").map((file) => file.name)).toEqual(["ficha.pdf"]);
  expect(await loadEvidence(photo.id)).toBeNull();
});

test("navegador sem espaço: avisa e não deixa o arquivo na lista", async () => {
  vi.stubGlobal("indexedDB", { open: () => { throw new Error("QuotaExceededError"); } });
  const { listCustomerDocuments, saveCustomerFiles } = await import("../../src/demo/services/customerDocumentService");
  await expect(saveCustomerFiles("c1", { added: [{ file: pdf("a.pdf"), kind: "pdf", description: "" }], described: {}, removed: [] })).rejects.toThrow("espaço");
  expect(listCustomerDocuments("c1")).toEqual([]);
});
