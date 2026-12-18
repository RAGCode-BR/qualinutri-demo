import { validatePhone } from "../contacts/brazilianPhone";

/** Regras da aba "Identificação" do cadastro de clientes, iguais na tela e nos serviços. */

export const CUSTOMER_KINDS = [
  { value: "cliente", label: "Cliente" },
  { value: "cliente_fornecedor", label: "Cliente e fornecedor" },
] as const;
export const PERSON_TYPES = [
  { value: "fisica", label: "Física" },
  { value: "juridica", label: "Jurídica" },
] as const;
/** Indicador da inscrição estadual na NF-e. */
export const IE_INDICATORS = [
  { value: "contribuinte", label: "Contribuinte" },
  { value: "isento", label: "Contribuinte isento" },
  { value: "nao_contribuinte", label: "Não contribuinte" },
] as const;

export function optionLabel(options: readonly { value: string; label: string }[], value: string | null | undefined) {
  return options.find((option) => option.value === value)?.label ?? null;
}

export type CustomerContact = { name: string; role: string; phone: string };

/**
 * Campos como o formulário os guarda: texto vazio significa "não informado".
 * `category`, `legendColor` e `legendLabel` estão fora da tela por enquanto; só se preserva o que já foi gravado.
 */
export type CustomerIdentification = {
  kind: string;
  /** Nome que sai na nota; vazio usa o nome/razão social. */
  invoiceName: string;
  personType: string;
  ieIndicator: string;
  stateRegistration: string;
  rg: string;
  rgIssuer: string;
  rgState: string;
  rgIssuedOn: string;
  phoneSecondary: string;
  whatsapp: string;
  contacts: CustomerContact[];
  website: string;
  category: string;
  activity: string;
  deliveryRegion: string;
  renasem: string;
  legendColor: string;
  legendLabel: string;
  registeredOn: string;
  active: boolean;
};

export type IdentificationField = keyof CustomerIdentification | "legalName" | "document" | "phone" | "email";
export type FieldProblem = { field: IdentificationField; message: string };

type Basics = { document?: string | null; email?: string | null };

/** Pessoa física com inscrição estadual de contribuinte. */
export function isRuralProducer(customer: { personType?: string | null; ieIndicator?: string | null }) {
  return customer.personType === "fisica" && customer.ieIndicator === "contribuinte";
}

const has = (value: string | null | undefined) => Boolean(value?.trim());

/** O que um cadastro novo precisa ter. Nos antigos, vira aviso de cadastro incompleto. */
export function requiredProblems(identification: CustomerIdentification, basics: Basics): FieldProblem[] {
  const problems: FieldProblem[] = [];
  if (!identification.personType) problems.push({ field: "personType", message: "Escolha o tipo de pessoa." });
  if (!identification.ieIndicator) problems.push({ field: "ieIndicator", message: "Escolha o indicador da inscrição estadual." });
  if (!isRuralProducer(identification)) return problems;
  const why = "Obrigatório para produtor rural.";
  if (!has(basics.document)) problems.push({ field: "document", message: why });
  if (!has(identification.rg)) problems.push({ field: "rg", message: why });
  if (!has(identification.whatsapp)) problems.push({ field: "whatsapp", message: why });
  if (!has(basics.email)) problems.push({ field: "email", message: why });
  return problems;
}

/** Datas no formato AAAA-MM-DD que existem no calendário. */
export function isRealDate(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
}

/**
 * Erros de preenchimento. `previous` são os valores já gravados: um dado antigo fora do
 * padrão só é conferido quando a pessoa mexe nele.
 */
export function formatProblems(identification: CustomerIdentification, previous: CustomerIdentification | null, today: string): FieldProblem[] {
  const problems: FieldProblem[] = [];
  const touched = (field: keyof CustomerIdentification) => !previous || previous[field] !== identification[field];
  if (identification.ieIndicator === "contribuinte") {
    if (!has(identification.stateRegistration)) problems.push({ field: "stateRegistration", message: "Informe a inscrição estadual do contribuinte." });
    else if (touched("stateRegistration") && !/^\d{8,14}$/.test(identification.stateRegistration.replace(/[.\-/\s]/g, ""))) {
      problems.push({ field: "stateRegistration", message: "Inscrição estadual inválida. Use de 8 a 14 números." });
    }
  }
  for (const field of ["rgIssuedOn", "registeredOn"] as const) {
    const value = identification[field];
    if (value && touched(field) && (!isRealDate(value) || value > today)) problems.push({ field, message: "Informe uma data válida, até hoje." });
  }
  for (const field of ["phoneSecondary", "whatsapp"] as const) {
    const phone = validatePhone(identification[field]);
    if (touched(field) && !phone.valid) problems.push({ field, message: phone.message });
  }
  if (identification.invoiceName.replace(/\s+/g, " ").trim().length > 60) {
    problems.push({ field: "invoiceName", message: `A nota aceita até 60 caracteres; este tem ${identification.invoiceName.replace(/\s+/g, " ").trim().length}.` });
  }
  if (identification.contacts.some((contact) => !contact.name.trim() && (contact.role.trim() || contact.phone.trim()))) {
    problems.push({ field: "contacts", message: "Informe o nome do contato." });
  }
  const knownContacts = new Set(previous?.contacts.map((contact) => contact.phone));
  const badContact = identification.contacts.find((contact) => !knownContacts.has(contact.phone) && !validatePhone(contact.phone).valid);
  if (badContact) problems.push({ field: "contacts", message: `Telefone do contato ${badContact.name.trim() || "sem nome"} inválido.` });
  return problems;
}

const text = (value: string) => value.trim() || null;
/** Telefone com a pontuação padrão; número antigo fora do padrão fica como está. */
const phoneText = (value: string) => { const phone = validatePhone(value); return phone.valid ? phone.formatted : text(value); };

/** Colunas da tabela customers. Só contribuinte guarda inscrição estadual. */
export function identificationColumns(identification: CustomerIdentification) {
  return {
    kind: identification.kind || "cliente",
    invoice_name: text(identification.invoiceName.replace(/\s+/g, " ")),
    person_type: text(identification.personType),
    ie_indicator: text(identification.ieIndicator),
    state_registration: identification.ieIndicator === "isento" || identification.ieIndicator === "nao_contribuinte" ? null : text(identification.stateRegistration),
    rg: text(identification.rg),
    rg_issuer: text(identification.rgIssuer),
    rg_state: text(identification.rgState),
    rg_issued_on: text(identification.rgIssuedOn),
    phone_secondary: phoneText(identification.phoneSecondary),
    whatsapp: phoneText(identification.whatsapp),
    contacts: identification.contacts.filter((contact) => contact.name.trim())
      .map((contact) => ({ name: contact.name.trim(), role: contact.role.trim(), phone: phoneText(contact.phone) ?? "" })),
    website: text(identification.website),
    category: text(identification.category),
    activity: text(identification.activity),
    delivery_region: text(identification.deliveryRegion),
    renasem: text(identification.renasem),
    legend_color: text(identification.legendColor),
    legend_label: identification.legendColor ? text(identification.legendLabel) : null,
    ...(identification.registeredOn && { registered_on: identification.registeredOn }),
    active: identification.active,
  };
}

export type IdentificationRow = Partial<{ [Key in Exclude<keyof ReturnType<typeof identificationColumns>, "contacts" | "active" | "kind" | "registered_on">]: string | null }>
  & { kind?: string; registered_on?: string; contacts?: unknown; active?: boolean; created_at?: string; document?: string | null };

export function readContacts(value: unknown): CustomerContact[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object")
    .map((item) => ({ name: String(item.name ?? ""), role: String(item.role ?? ""), phone: String(item.phone ?? "") }));
}

/** Cliente gravado → formulário. Cadastros de antes destes campos não os têm. */
export function toIdentification(row: IdentificationRow | undefined, today: string): CustomerIdentification {
  return {
    kind: row?.kind ?? "cliente",
    invoiceName: row?.invoice_name ?? "",
    personType: row?.person_type ?? "",
    ieIndicator: row?.ie_indicator ?? "",
    stateRegistration: row?.state_registration ?? "",
    rg: row?.rg ?? "",
    rgIssuer: row?.rg_issuer ?? "",
    rgState: row?.rg_state ?? "",
    rgIssuedOn: row?.rg_issued_on ?? "",
    phoneSecondary: row?.phone_secondary ?? "",
    whatsapp: row?.whatsapp ?? "",
    contacts: readContacts(row?.contacts),
    website: row?.website ?? "",
    category: row?.category ?? "",
    activity: row?.activity ?? "",
    deliveryRegion: row?.delivery_region ?? "",
    renasem: row?.renasem ?? "",
    legendColor: row?.legend_color ?? "",
    legendLabel: row?.legend_label ?? "",
    registeredOn: row?.registered_on ?? (row ? row.created_at?.slice(0, 10) ?? "" : today),
    active: row?.active ?? true,
  };
}

/** Próximo código na sequência C00001, C00002… (mesma regra do banco, em customers_assign_code). */
export function nextCustomerCode(codes: readonly (string | null | undefined)[]) {
  const last = codes.reduce((max, code) => /^C\d{1,15}$/.test(code ?? "") ? Math.max(max, Number(code!.slice(1))) : max, 0);
  return `C${String(last + 1).padStart(5, "0")}`;
}
