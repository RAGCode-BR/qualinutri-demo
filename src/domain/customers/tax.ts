import type { Json } from "../../types/database.types";

/**
 * Regras da aba "Tributação" do cadastro de clientes, iguais na tela e nos serviços.
 * Os códigos são os dos documentos fiscais: NF-e 4.00 (leiauteNFe e DFeTiposBasicos) e NFS-e padrão ABRASF.
 */

const coded = (code: string, label: string) => ({ value: code, label: `${code} · ${label}` });

/** motDesICMS da NF-e. O 16 (Olimpíadas Rio 2016) ficou de fora. */
export const ICMS_RELIEF_REASONS = [
  coded("1", "Táxi"), coded("3", "Produtor agropecuário"), coded("4", "Frotista/locadora"), coded("5", "Diplomático/consular"),
  coded("6", "Utilitários e motocicletas da Amazônia Ocidental e Áreas de Livre Comércio"), coded("7", "SUFRAMA"),
  coded("8", "Venda a órgão público"), coded("9", "Outros"), coded("10", "Deficiente condutor"), coded("11", "Deficiente não condutor"),
  coded("12", "Órgão de fomento e desenvolvimento agropecuário"), coded("90", "Solicitado pelo Fisco"),
];
export const ISS_WITHHOLDING = [coded("1", "Sim"), coded("2", "Não")];
export const ISS_WITHHOLDING_AGENT = [coded("1", "Tomador"), coded("2", "Intermediário")];
export const ISS_LIABILITY = [
  coded("1", "Exigível"), coded("2", "Não incidência"), coded("3", "Isenção"), coded("4", "Exportação"), coded("5", "Imunidade"),
  coded("6", "Suspensa por decisão judicial"), coded("7", "Suspensa por processo administrativo"),
];
/** tpEnteGov da NF-e: só para cliente da administração pública. */
export const GOVERNMENT_ENTITIES = [
  coded("1", "União"), coded("2", "Estado"), coded("3", "Distrito Federal"), coded("4", "Município"), coded("5", "Consórcio público"), coded("6", "Comitê Gestor do IBS"),
];
export const YES_NO = [{ value: "sim", label: "Sim" }, { value: "nao", label: "Não" }];

/** Campos como o formulário os guarda: texto vazio significa "não informado". */
export const emptyTax = {
  cnae: "", cnae_description: "", mva_margin: "", average_tax_load: "", fiscal_email: "", suframa: "", municipal_registration: "",
  icms_relief_reason: "", simples: "", xml_download: "", iss_withholding: "", iss_withholding_agent: "", iss_liability: "", rntrc: "", cfps: "", government_entity: "",
};
export type CustomerTax = typeof emptyTax;
export type TaxField = keyof CustomerTax;
export type TaxProblem = { block: "tax"; field: TaxField; message: string };

const FIELDS = Object.keys(emptyTax) as TaxField[];
const PERCENT: readonly TaxField[] = ["mva_margin", "average_tax_load"];
const BOOLEAN: readonly TaxField[] = ["simples", "xml_download"];
const DIGITS: readonly TaxField[] = ["suframa", "rntrc", "cfps"];

/** "35", "35,5" ou "35,5%" → número; null quando não é um percentual. */
export function parsePercent(value: string): number | null {
  const text = value.replace(/[%\s]/g, "");
  return /^\d{1,3}(,\d{1,4})?$/.test(text) ? Number(text.replace(",", ".")) : null;
}

/** Cadastros de antes desta aba não têm a coluna. */
export function toTax(value: Json | null | undefined): CustomerTax {
  const source = value && typeof value === "object" && !Array.isArray(value) ? value : {};
  return Object.fromEntries(FIELDS.map((field) => {
    const item = source[field];
    return [field, typeof item === "boolean" ? (item ? "sim" : "nao") : typeof item === "number" ? String(item).replace(".", ",") : typeof item === "string" ? item : ""];
  })) as CustomerTax;
}

/** Erros de preenchimento; o que já estava gravado só é conferido quando a pessoa mexe. */
export function taxProblems(tax: CustomerTax, previous: CustomerTax | null): TaxProblem[] {
  const problems: TaxProblem[] = [];
  const add = (field: TaxField, message: string) => problems.push({ block: "tax", field, message });
  const check = (field: TaxField) => Boolean(tax[field].trim()) && tax[field] !== previous?.[field];
  const digits = (field: TaxField) => tax[field].replace(/\D/g, "");

  if (check("cnae") && digits("cnae").length !== 7) add("cnae", "CNAE inválido. Use os 7 números.");
  const mva = parsePercent(tax.mva_margin);
  if (check("mva_margin") && mva === null) add("mva_margin", "Percentual inválido. Exemplo: 35,50.");
  const load = parsePercent(tax.average_tax_load);
  if (check("average_tax_load") && (load === null || load > 100)) add("average_tax_load", "Informe de 0 a 100. Exemplo: 7,5.");
  if (check("fiscal_email") && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(tax.fiscal_email.trim())) add("fiscal_email", "E-mail inválido. Confira o endereço digitado.");
  if (check("suframa") && !/^\d{8,9}$/.test(digits("suframa"))) add("suframa", "Inscrição Suframa inválida. Use 8 ou 9 números.");
  // A nota é rejeitada com este motivo sem a inscrição.
  if (tax.icms_relief_reason === "7" && !digits("suframa")) add("suframa", "Obrigatória para o motivo 7 · SUFRAMA.");
  if (check("rntrc") && !/^\d{8,9}$/.test(digits("rntrc"))) add("rntrc", "RNTRC inválido. Use 8 ou 9 números.");
  if (check("cfps") && !/^\d{3,4}$/.test(digits("cfps"))) add("cfps", "CFPS inválido. Use 3 ou 4 números.");
  return problems;
}

/** Coluna da tabela customers. Sem retenção de ISS não há responsável. */
export function taxColumns(tax: CustomerTax): { tax_details: Json } {
  const kept = { ...tax, cnae: tax.cnae.replace(/\D/g, ""), cnae_description: tax.cnae.trim() ? tax.cnae_description : "", iss_withholding_agent: tax.iss_withholding === "1" ? tax.iss_withholding_agent : "" };
  const entries = FIELDS.map((field): [string, string | number | boolean | null] => {
    const text = kept[field].trim();
    if (!text) return [field, null];
    if (BOOLEAN.includes(field)) return [field, text === "sim"];
    if (PERCENT.includes(field)) return [field, parsePercent(text)];
    return [field, DIGITS.includes(field) ? text.replace(/\D/g, "") : text];
  });
  return { tax_details: entries.some(([, value]) => value !== null) ? Object.fromEntries(entries) : null };
}
