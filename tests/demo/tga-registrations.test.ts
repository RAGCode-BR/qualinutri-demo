import { expect, test } from "vitest";
import { filterParties, isCustomer, isSupplier, parseTga } from "../../src/demo/registrations/tga";
import { partyCustomer } from "../../src/demo/registrations/customer";

function row(code = "C000001", kind = "C") {
  const data = Array.from({ length: 2239 }, () => " ");
  const put = (offset: number, value: string) => [...value].forEach((char, i) => { data[offset + i] = char; });
  put(0, "C00001"); put(6, code); put(21, "Nome fantasia"); put(56, "João de Teste");
  put(126, "000.000.000-00"); put(146, "ISENTO"); put(166, kind); put(167, "Rua de Teste");
  put(227, "Centro"); put(247, "Juara"); put(279, "MT"); put(281, "78575-000"); put(290, "(66)99999-0000"); put(572, "teste@example.com");
  return data.join("");
}
test("papel vem do campo de tipo, não do prefixo; ambos aparece nas duas consultas", () => {
  const result = parseTga([row("F000001", "C"), row("C000002", "F"), row("C000003", "A")].join("\r\n"), "export.txt");
  expect(result).toMatchObject({ customers: 1, suppliers: 1, both: 1, repeatedDocuments: 2 });
  expect(result.parties.filter(isCustomer)).toHaveLength(2);
  expect(result.parties.filter(isSupplier)).toHaveLength(2);
  expect(filterParties(result.parties, "customers", "joao")).toHaveLength(2);
  expect(filterParties(result.parties, "suppliers", "66999990000")).toHaveLength(2);
  expect(filterParties(result.parties, "all", "C000002")).toHaveLength(1);
  result.parties[0].document = "12.944.170/0003-75";
  result.parties[1].code = "F000037";
  expect(filterParties(result.parties, "all", "F000037")).toEqual([result.parties[1]]);
  expect(filterParties(result.parties, "all", "12944170000375")).toEqual([result.parties[0]]);
});
test("campos vazios e documentos inválidos são preservados sem CPF inventado", () => {
  const result = parseTga(row(), "export.txt");
  expect(result.parties[0]).toMatchObject({ city: "Juara", state: "MT", name: "João de Teste", phoneSecondary: "", email: "teste@example.com" });
  const customer = partyCustomer(result.parties[0]);
  expect(customer.document).toBeNull();
  expect(customer.legacy_details).toMatchObject({ document_raw: "000.000.000-00", source_file: "export.txt" });
  expect(result.parties[0].raw).toBe(row());
});
test("observações em várias linhas não viram cadastros e truncamentos interrompem a prévia", () => {
  const source = row() + "\r\nS00001C000001        anotação\nsegunda linha\r\nE00001C000001        complemento";
  expect(parseTga(source, "export.txt")).toMatchObject({ auxiliary: 2, parties: [expect.anything()] });
  expect(() => parseTga(row().slice(0, -20), "truncado.txt")).toThrow("esperado: 2239");
  expect(() => parseTga(row() + "\r\n" + row(), "duplicado.txt")).toThrow("Código repetido");
  expect(() => parseTga(row("C000001", "Z"), "tipo.txt")).toThrow("Tipo desconhecido");
  expect(() => parseTga("outro arquivo", "outro.txt")).toThrow("Não foram encontrados");
});
