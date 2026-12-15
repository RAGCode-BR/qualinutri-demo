import type { Json } from "../../types/database.types";
import { validatePhone } from "../contacts/brazilianPhone";
import { formatMoneyInput, parseMoney } from "../money/brazilianMoney";

/** Regras da aba "Referências" do cadastro de clientes, iguais na tela e nos serviços. */

export type ReferenceField = "name" | "phone" | "average_delay" | "largest_purchase" | "total_purchases" | "open_amount" | "overdue_amount" | "credit_limit" | "branch" | "account" | "notes";
export type ReferenceKind = "commercial" | "personal" | "bank";
type FieldType = "text" | "phone" | "money" | "days" | "notes";
export type ReferenceFieldConfig = { name: ReferenceField; label: string; type: FieldType; wide?: boolean };

const name = (label: string): ReferenceFieldConfig => ({ name: "name", label, type: "text", wide: true });
const phone: ReferenceFieldConfig = { name: "phone", label: "Telefone", type: "phone", wide: true };
const notes: ReferenceFieldConfig = { name: "notes", label: "Observações", type: "notes" };

/** Cada tipo é um quadro da aba, com os seus campos. O primeiro campo é o único obrigatório. */
export const REFERENCE_KINDS: readonly { id: ReferenceKind; label: string; title: string; fields: readonly ReferenceFieldConfig[] }[] = [
  {
    id: "commercial", label: "Comerciais", title: "Referência comercial",
    fields: [
      name("Nome"), phone,
      { name: "average_delay", label: "Média de atraso (dias)", type: "days" },
      { name: "largest_purchase", label: "Maior compra (R$)", type: "money" },
      { name: "total_purchases", label: "Total de compras (R$)", type: "money" },
      { name: "open_amount", label: "Valor em aberto (R$)", type: "money" },
      { name: "overdue_amount", label: "Valor em atraso (R$)", type: "money" },
      { name: "credit_limit", label: "Limite (R$)", type: "money" },
      notes,
    ],
  },
  { id: "personal", label: "Pessoais", title: "Referência pessoal", fields: [name("Nome"), phone, notes] },
  {
    id: "bank", label: "Bancárias", title: "Referência bancária",
    fields: [name("Banco"), phone, { name: "branch", label: "Agência", type: "text" }, { name: "account", label: "Conta", type: "text" }, notes],
  },
];

/** Campos como o formulário os guarda: texto vazio significa "não informado". */
export type CustomerReference = { id: string } & Partial<Record<ReferenceField, string>>;
export type CustomerReferences = Record<ReferenceKind, CustomerReference[]>;
export type ReferenceProblem = { block: "references"; kind: ReferenceKind; id: string; field: ReferenceField; message: string };

const filled = (reference: CustomerReference, fields: readonly ReferenceFieldConfig[]) => fields.some((field) => reference[field.name]?.trim());

/** Cadastros de antes desta aba não têm a coluna. */
export function toReferences(value: Json | null | undefined): CustomerReferences {
  const source = value && typeof value === "object" && !Array.isArray(value) ? value : {};
  return Object.fromEntries(REFERENCE_KINDS.map(({ id, fields }) => {
    const list = source[id];
    return [id, (Array.isArray(list) ? list : []).flatMap((item, index) => {
      if (!item || typeof item !== "object" || Array.isArray(item)) return [];
      const values = fields.map((field) => {
        const saved = item[field.name];
        return [field.name, typeof saved === "number" ? (field.type === "money" ? formatMoneyInput(saved) : String(saved)) : typeof saved === "string" ? saved : ""];
      });
      return [{ ...Object.fromEntries(values), id: typeof item.id === "string" ? item.id : String(index + 1) } as CustomerReference];
    })];
  })) as CustomerReferences;
}

/** Erros de preenchimento; o que já estava gravado só é conferido quando a pessoa mexe. Referência toda em branco é ignorada. */
export function referenceProblems(references: CustomerReferences, previous: CustomerReferences | null): ReferenceProblem[] {
  return REFERENCE_KINDS.flatMap(({ id: kind, fields }) => references[kind].filter((reference) => filled(reference, fields)).flatMap((reference) => {
    const saved = previous?.[kind].find((item) => item.id === reference.id);
    return fields.flatMap((field, index): ReferenceProblem[] => {
      const text = reference[field.name]?.trim() ?? "";
      const problem = (message: string): ReferenceProblem[] => [{ block: "references", kind, id: reference.id, field: field.name, message }];
      if (index === 0 && !text) return problem(kind === "bank" ? "Informe o banco." : "Informe o nome.");
      if (!text || text === saved?.[field.name]) return [];
      if (field.type === "phone") { const result = validatePhone(text); return result.valid ? [] : problem(result.message); }
      if (field.type === "money" && parseMoney(text) === null) return problem("Valor inválido. Exemplo: 3.000,00.");
      if (field.type === "days" && !/^\d{1,4}$/.test(text)) return problem("Informe só o número de dias.");
      return [];
    });
  }));
}

/** Coluna da tabela customers. */
export function referenceColumns(references: CustomerReferences): { customer_references: Json } {
  return {
    customer_references: Object.fromEntries(REFERENCE_KINDS.map(({ id, fields }) => [id, references[id].filter((reference) => filled(reference, fields)).map((reference) => ({
      id: reference.id,
      ...Object.fromEntries(fields.map((field): [string, string | number | null] => {
        const text = reference[field.name]?.trim();
        if (!text) return [field.name, null];
        if (field.type === "money") return [field.name, parseMoney(text)];
        if (field.type === "days") return [field.name, Number(text)];
        const result = field.type === "phone" ? validatePhone(text) : null;
        return [field.name, result?.valid ? result.formatted : text];
      })),
    }))])),
  };
}
