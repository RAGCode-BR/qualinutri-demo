import type { Json } from "../../types/database.types";
import { validatePhone } from "../contacts/brazilianPhone";
import { validateDocument } from "../documents/brazilianDocument";
import { formatMoneyInput, parseMoney } from "../money/brazilianMoney";
import { isRealDate } from "./identification";

/** Regras da aba "Pessoa física" do cadastro de clientes, iguais na tela e nos serviços. Nada aqui é obrigatório. */

export const SEXES = [
  { value: "masculino", label: "Masculino" },
  { value: "feminino", label: "Feminino" },
] as const;
export const MARITAL_STATUSES = [
  { value: "solteiro", label: "Solteiro(a)" },
  { value: "casado", label: "Casado(a)" },
  { value: "uniao_estavel", label: "União estável" },
  { value: "separado", label: "Separado(a)" },
  { value: "divorciado", label: "Divorciado(a)" },
  { value: "viuvo", label: "Viúvo(a)" },
] as const;
export const HOUSING_TYPES = [
  { value: "propria", label: "Própria" },
  { value: "financiada", label: "Financiada" },
  { value: "alugada", label: "Alugada" },
  { value: "cedida", label: "Cedida" },
  { value: "familiar", label: "Com familiares" },
] as const;

/** Campos como o formulário os guarda: texto vazio significa "não informado". */
export const emptyPersonal = {
  birthplace: "", birth_state: "", sex: "", marital_status: "", birth_date: "", father_name: "", mother_name: "",
  employer: "", employer_address: "", employer_phone: "", hired_on: "", occupation: "", income: "",
  housing: "", rent: "", residence_time: "", assets: "",
  spouse_name: "", spouse_birth_date: "", spouse_cpf: "", spouse_rg: "", spouse_employer: "", spouse_employer_phone: "",
  spouse_occupation: "", spouse_income: "", spouse_father_name: "", spouse_mother_name: "", spouse_birthplace: "",
};
export type CustomerPersonal = typeof emptyPersonal;
export type PersonalField = keyof CustomerPersonal;
export type PersonalProblem = { block: "personal"; field: PersonalField; message: string };

const FIELDS = Object.keys(emptyPersonal) as PersonalField[];
const SPOUSE_FIELDS = FIELDS.filter((field) => field.startsWith("spouse_"));
const DATES = ["birth_date", "hired_on", "spouse_birth_date"] as const;
const PHONES = ["employer_phone", "spouse_employer_phone"] as const;
const MONEY: readonly PersonalField[] = ["income", "rent", "assets", "spouse_income"];

export const hasSpouse = (personal: Pick<CustomerPersonal, "marital_status">) => personal.marital_status === "casado" || personal.marital_status === "uniao_estavel";
export const spouseFilled = (personal: CustomerPersonal) => SPOUSE_FIELDS.some((field) => personal[field].trim());

/** Cliente gravado → formulário. Cadastros de antes desta aba não têm a coluna. */
export function toPersonal(value: Json | null | undefined): CustomerPersonal {
  const source = value && typeof value === "object" && !Array.isArray(value) ? value : {};
  return Object.fromEntries(FIELDS.map((field) => {
    const item = source[field];
    return [field, typeof item === "number" ? formatMoneyInput(item) : typeof item === "string" ? item : ""];
  })) as CustomerPersonal;
}

/** Erros de preenchimento; o que já estava gravado só é conferido quando a pessoa mexe. */
export function personalProblems(personal: CustomerPersonal, previous: CustomerPersonal | null, today: string): PersonalProblem[] {
  const problems: PersonalProblem[] = [];
  const add = (field: PersonalField, message: string) => problems.push({ block: "personal", field, message });
  const spouse = hasSpouse(personal);
  const check = (field: PersonalField) => Boolean(personal[field].trim()) && personal[field] !== previous?.[field] && (spouse || !field.startsWith("spouse_"));

  for (const field of DATES) {
    if (check(field) && (!isRealDate(personal[field]) || personal[field] > today || personal[field] < "1900-01-01")) add(field, "Informe uma data válida, até hoje.");
  }
  for (const field of PHONES) {
    const phone = validatePhone(personal[field]);
    if (check(field) && !phone.valid) add(field, phone.message);
  }
  for (const field of MONEY) {
    if (check(field) && (field !== "rent" || personal.housing === "alugada") && parseMoney(personal[field]) === null) add(field, "Valor inválido. Exemplo: 3.000,00.");
  }
  if (check("spouse_cpf")) {
    const cpf = validateDocument(personal.spouse_cpf);
    if (!cpf.valid || cpf.kind !== "cpf") add("spouse_cpf", "CPF inválido. Confira os números.");
  }
  if (spouse && !personal.spouse_name.trim() && spouseFilled(personal)) add("spouse_name", "Informe o nome do cônjuge.");
  return problems;
}

/** Coluna da tabela customers. Só casado ou em união estável guarda cônjuge, e só moradia alugada guarda aluguel. */
export function personalColumns(personal: CustomerPersonal): { personal_details: Json } {
  const kept = { ...personal, ...(personal.housing !== "alugada" && { rent: "" }), ...(!hasSpouse(personal) && Object.fromEntries(SPOUSE_FIELDS.map((field) => [field, ""]))) };
  const entries = FIELDS.map((field): [string, string | number | null] => {
    const text = kept[field].trim();
    if (!text) return [field, null];
    if (MONEY.includes(field)) return [field, parseMoney(text)];
    const formatted = field === "spouse_cpf" ? validateDocument(text) : (PHONES as readonly string[]).includes(field) ? validatePhone(text) : null;
    return [field, formatted?.valid ? formatted.formatted : text];
  });
  return { personal_details: entries.some(([, value]) => value !== null) ? Object.fromEntries(entries) : null };
}
