export type TgaParty = {
  id: string; company: string; code: string; kind: "C" | "F" | "A";
  name: string; tradeName: string; document: string; registration: string;
  street: string; district: string; city: string; state: string; postalCode: string;
  phone: string; phoneSecondary: string; email: string; raw: string;
  sourceFile: string; importedAt: string; active: boolean;
};
export type TgaPreview = {
  parties: TgaParty[]; customers: number; suppliers: number; both: number;
  auxiliary: number; repeatedDocuments: number; missingDocuments: number;
};
export const kindLabels = { C: "Cliente", F: "Fornecedor", A: "Cliente e fornecedor" };
export const isCustomer = (p: TgaParty) => p.kind === "C" || p.kind === "A";
export const isSupplier = (p: TgaParty) => p.kind === "F" || p.kind === "A";

/** Layout observado no CFO de 25/11/2026: cadastro C com 2.239 caracteres CP1252.
 * Campos não mapeados e registros auxiliares são preservados no arquivo original.
 * O prefixo do código não determina o papel; a coluna 167 contém C/F/A.
 */
export function parseTga(text: string, fileName: string): TgaPreview {
  if (text.length > 30_000_000) throw new Error("O arquivo excede 30 MB.");
  const parties: TgaParty[] = [];
  const ids = new Set<string>();
  let auxiliary = 0;
  const lines = text.split(/\r\n|\n/);
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    if (!/^C\d{5}[CF]\d{6}/.test(line)) {
      if (/^[RSTEJ]\d{5}/.test(line)) auxiliary++;
      continue;
    }
    if (line.length !== 2239) throw new Error(`Cadastro na linha ${index + 1} tem ${line.length} caracteres; esperado: 2239. A importação não foi aplicada.`);
    const at = (start: number, end: number) => line.slice(start, end).trim();
    const company = at(1, 6), code = at(6, 21), kind = at(166, 167);
    if (!["C", "F", "A"].includes(kind)) throw new Error(`Tipo desconhecido no cadastro ${code}: ${kind}.`);
    const id = `tga:${company}:${code}`;
    if (ids.has(id)) throw new Error(`Código repetido no arquivo: ${code}, empresa ${company}.`);
    ids.add(id);
    const name = at(56, 116) || at(21, 56);
    if (!name) throw new Error(`Cadastro ${code} sem nome.`);
    parties.push({ id, company, code, kind: kind as TgaParty["kind"], name, tradeName: at(21, 56),
      document: at(126, 146), registration: at(146, 166), street: at(167, 227), district: at(227, 247),
      city: at(247, 279), state: at(279, 281), postalCode: at(281, 290), phone: at(290, 305),
      phoneSecondary: at(557, 572), email: at(572, 732).match(/[^\s;<>]+@[^\s;<>]+\.[^\s;<>]+/)?.[0] ?? "",
      raw: line, sourceFile: fileName, importedAt: "", active: true });
  }
  if (!parties.length) throw new Error("Não foram encontrados cadastros no formato CFO compatível com este sistema.");
  const documents = parties.map(p => p.document.replace(/\D/g, "")).filter(Boolean);
  return { parties, customers: parties.filter(p => p.kind === "C").length, suppliers: parties.filter(p => p.kind === "F").length,
    both: parties.filter(p => p.kind === "A").length, auxiliary,
    repeatedDocuments: documents.length - new Set(documents).size, missingDocuments: parties.length - documents.length };
}

export function filterParties(parties: TgaParty[], kind: "all" | "customers" | "suppliers" | "both", search: string) {
  const normalize = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const query = normalize(search.trim()), digits = search.replace(/\D/g, "");
  return parties.filter(p => (kind === "all" || kind === "customers" && isCustomer(p) || kind === "suppliers" && isSupplier(p) || kind === "both" && p.kind === "A")
    && (!query || [p.name, p.tradeName, p.code, p.document, p.city, p.phone, p.email].some(v => normalize(v).includes(query))
      || /^[\d\s()./+\-]+$/.test(search.trim()) && digits.length >= 3 && [p.document, p.phone, p.phoneSecondary].some(v => v.replace(/\D/g, "").includes(digits))));
}
