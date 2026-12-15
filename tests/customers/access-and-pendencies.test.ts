import { beforeEach, expect, test, vi } from "vitest";
import { can } from "../../src/domain/access/permissions";
import { customerPendencies } from "../../src/domain/customers/pendencies";
import { installMemoryStorage } from "../demo/memoryStorage";

beforeEach(() => { installMemoryStorage(); vi.resetModules(); });

test("cadastro completo não tem pendência; faltas e dados inválidos são listados", () => {
  expect(customerPendencies({ document: "529.982.247-25", phone: "(66) 99912-3456", email: "a@b.com" })).toEqual([]);
  expect(customerPendencies({ document: null, phone: " ", email: null })).toEqual(["CPF/CNPJ", "telefone", "e-mail"]);
  expect(customerPendencies({ document: null, document_raw: "123", phone: "99", email: "sem-arroba" })).toEqual(["CPF/CNPJ válido", "telefone válido", "e-mail válido"]);
});

test("permissões: consulta, inativo e sem usuário são negados; liberar venda é só do administrador", () => {
  expect(can({ role: "administrador" }, "sales.release")).toBe(true);
  expect(can({ role: "comercial" }, "customers.documents")).toBe(true);
  expect(can({ role: "comercial" }, "sales.release")).toBe(false);
  expect(can({ role: "consulta" }, "customers.view")).toBe(false);
  expect(can({ role: "administrador", active: false }, "customers.view")).toBe(false);
  expect(can(null, "customers.view")).toBe(false);
});

test("documentos: registra autor e data, mantém os antigos e recusa quem não tem permissão", async () => {
  localStorage.setItem("qualinutri-demo:docs:c1", JSON.stringify([{ id: "antigo", name: "ficha.pdf", type: "application/pdf", size: 1 }]));
  const { setDemoRole } = await import("../../src/demo/app/session");
  const { addCustomerDocuments, listCustomerDocuments } = await import("../../src/demo/services/customerDocumentService");
  const { listCustomers } = await import("../../src/demo/services/customerService");
  const saved = await addCustomerDocuments("c1", [new File(["x"], "contrato.pdf", { type: "application/pdf" })]);
  expect(saved.map((doc) => doc.name)).toEqual(["ficha.pdf", "contrato.pdf"]);
  expect(saved[1]).toMatchObject({ addedBy: "Usuário Demonstração", addedById: "demo-admin" });
  expect(saved[1].addedAt).toBeTruthy();
  expect(listCustomerDocuments("c1")).toEqual(saved);
  setDemoRole("consulta");
  expect(() => listCustomerDocuments("c1")).toThrow("permissão");
  await expect(addCustomerDocuments("c1", [])).rejects.toThrow("permissão");
  await expect(listCustomers()).rejects.toThrow("permissão");
});
