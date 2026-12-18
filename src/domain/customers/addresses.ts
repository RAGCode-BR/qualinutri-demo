import type { Json } from "../../types/database.types";
import { isValidPostalCode } from "../address/brazilianAddress";
import { validatePhone } from "../contacts/brazilianPhone";

/** Regras da aba "Endereço" do cadastro de clientes, iguais na tela e nos serviços. */

/** Campos como o formulário os guarda: texto vazio significa "não informado". */
export type CustomerAddress = {
  postal_code: string;
  street: string;
  number: string;
  po_box: string;
  complement: string;
  district: string;
  state: string;
  city: string;
  /** Código do município no IBGE, exigido na NF-e. */
  city_code: string;
  latitude: string;
  longitude: string;
  phone: string;
};
export type AddressField = keyof CustomerAddress;

export type DeliveryAddress = CustomerAddress & {
  id: string;
  /** Nome da propriedade ou do local. */
  name: string;
  /** Inscrição estadual da propriedade, quando é outra. */
  state_registration: string;
  /** Nome que sai na nota quando a venda é para esta propriedade; vazio usa "cliente – propriedade". */
  invoice_name: string;
  is_default: boolean;
};

export type CustomerAddresses = {
  main: CustomerAddress;
  billingSameAsMain: boolean;
  billing: CustomerAddress;
  /** Vazio: a entrega é no endereço principal. */
  deliveries: DeliveryAddress[];
};

/** `scope` é "main", "billing" ou o id do endereço de entrega. */
export type AddressProblem = { scope: string; field: AddressField | "name" | "state_registration" | "invoice_name"; message: string };

/** Limite do nome do destinatário na NF-e (o mesmo de invoiceName.ts, que importa este arquivo). */
const INVOICE_NAME_LIMIT = 60;

const COUNTRY = { country_code: "1058", country: "Brasil" };
export const COUNTRY_LABEL = `${COUNTRY.country_code} · ${COUNTRY.country}`;

export const emptyAddress: CustomerAddress = {
  postal_code: "", street: "", number: "", po_box: "", complement: "", district: "", state: "", city: "", city_code: "", latitude: "", longitude: "", phone: "",
};
const FIELDS = Object.keys(emptyAddress) as AddressField[];

type JsonObject = Record<string, Json | undefined>;
const asObject = (value: unknown): JsonObject => value && typeof value === "object" && !Array.isArray(value) ? value as JsonObject : {};
const asText = (value: Json | undefined) => typeof value === "string" ? value.trim() : "";

export function readAddress(value: unknown): CustomerAddress {
  const source = asObject(value);
  return Object.fromEntries(FIELDS.map((field) => [field, asText(source[field])])) as CustomerAddress;
}

export function readDeliveries(value: unknown): DeliveryAddress[] {
  if (!Array.isArray(value)) return [];
  return value.map((item, index) => {
    const source = asObject(item);
    return { ...readAddress(source), id: asText(source.id) || String(index + 1), name: asText(source.name), state_registration: asText(source.state_registration), invoice_name: asText(source.invoice_name), is_default: source.is_default === true };
  });
}

/** Cadastros de antes desta aba não têm as colunas de cobrança e entrega. */
export type AddressRow = { address?: Json | null; billing_address?: Json | null; delivery_addresses?: Json | null };

export function toAddresses(row: AddressRow | undefined): CustomerAddresses {
  return {
    main: readAddress(row?.address),
    billingSameAsMain: !row?.billing_address,
    billing: readAddress(row?.billing_address),
    deliveries: readDeliveries(row?.delivery_addresses),
  };
}

/** Endereço que pode ser copiado de um lugar para outro: tudo, menos o telefone. */
export const withoutPhone = ({ phone: _phone, ...address }: CustomerAddress): Omit<CustomerAddress, "phone"> => address;

const coordinate = (value: string) => value.trim().replace(",", ".");
const isCoordinate = (value: string, limit: number) => /^-?\d{1,3}(\.\d+)?$/.test(coordinate(value)) && Math.abs(Number(coordinate(value))) <= limit;

/** "-11.25, -57.51", como o mapa copia, vira latitude e longitude. */
export function splitCoordinates(value: string) {
  const match = /^\s*(-?\d{1,3}[.,]\d+)\s*[,;\s]\s*(-?\d{1,3}[.,]\d+)\s*$/.exec(value);
  return match ? { latitude: coordinate(match[1]), longitude: coordinate(match[2]) } : null;
}

/** Só com as duas coordenadas válidas existe um ponto no mapa. */
export function mapUrl(address: Pick<CustomerAddress, "latitude" | "longitude">) {
  return isCoordinate(address.latitude, 90) && isCoordinate(address.longitude, 180)
    ? `https://www.google.com/maps/search/?api=1&query=${coordinate(address.latitude)},${coordinate(address.longitude)}` : null;
}

const REQUIRED: Partial<Record<AddressField, string>> = {
  postal_code: "Informe o CEP.",
  street: "Informe a rua, estrada ou rodovia.",
  number: "Informe o número. Se não tiver, escreva SN.",
  district: "Informe o bairro. Na área rural, escreva Zona rural.",
  city: "Escolha a cidade.",
};

/**
 * Campos obrigatórios. O endereço principal completo, que vai na nota fiscal, é exigido no cadastro
 * novo; nos antigos, vira aviso. Cobrança e entrega só precisam dizer onde fica.
 */
export function isAddressFieldRequired(scope: string, field: AddressField, isNew: boolean) {
  return scope === "main" ? isNew && field in REQUIRED : field === "street" || field === "city";
}

/**
 * Erros de preenchimento. `previous` são os valores já gravados: um dado antigo fora do
 * padrão só é conferido quando a pessoa mexe nele.
 */
export function addressProblems(addresses: CustomerAddresses, previous: CustomerAddresses | null): AddressProblem[] {
  const problems: AddressProblem[] = [];
  function check(scope: string, address: CustomerAddress, saved: CustomerAddress | undefined) {
    const add = (field: AddressProblem["field"], message: string) => problems.push({ scope, field, message });
    const touched = (field: AddressField) => address[field].trim() !== (saved?.[field] ?? "");
    const postalCode = address.postal_code.trim();
    if (postalCode && touched("postal_code") && !isValidPostalCode(postalCode)) add("postal_code", "CEP inválido. Use 8 números, no formato 00000-000.");
    if (address.latitude.trim() || address.longitude.trim()) {
      if (!isCoordinate(address.latitude, 90)) add("latitude", "Latitude inválida. Exemplo: -11.2548.");
      if (!isCoordinate(address.longitude, 180)) add("longitude", "Longitude inválida. Exemplo: -57.5067.");
    }
    const phone = validatePhone(address.phone);
    if (touched("phone") && !phone.valid) add("phone", phone.message);
    for (const [field, message] of Object.entries(REQUIRED) as [AddressField, string][]) {
      if (!address[field].trim() && isAddressFieldRequired(scope, field, !previous)) add(field, message);
    }
  }

  check("main", addresses.main, previous?.main);
  if (!addresses.billingSameAsMain) check("billing", addresses.billing, previous?.billing);
  for (const delivery of addresses.deliveries) {
    const saved = previous?.deliveries.find((item) => item.id === delivery.id);
    check(delivery.id, delivery, saved);
    const registration = delivery.state_registration.trim();
    if (registration && registration !== saved?.state_registration && !/^\d{8,14}$/.test(registration.replace(/[.\-/\s]/g, ""))) {
      problems.push({ scope: delivery.id, field: "state_registration", message: "Inscrição estadual inválida. Use de 8 a 14 números." });
    }
    if (delivery.invoice_name.trim().length > INVOICE_NAME_LIMIT) {
      problems.push({ scope: delivery.id, field: "invoice_name", message: `A nota aceita até ${INVOICE_NAME_LIMIT} caracteres; este tem ${delivery.invoice_name.trim().length}.` });
    }
  }
  return problems;
}

function toJson(address: CustomerAddress) {
  const phone = validatePhone(address.phone);
  const values = { ...address, latitude: coordinate(address.latitude), longitude: coordinate(address.longitude), phone: (phone.valid && phone.formatted) || address.phone };
  const entries = FIELDS.map((field) => [field, values[field].trim() || null] as const);
  return entries.some(([, value]) => value) ? { ...Object.fromEntries(entries), ...COUNTRY } as Record<string, Json> : null;
}

/** Colunas da tabela customers. Cobrança vazia quer dizer "igual ao endereço principal". */
export function addressColumns(addresses: CustomerAddresses) {
  const chosen = addresses.deliveries.find((item) => item.is_default) ?? addresses.deliveries[0];
  return {
    address: toJson(addresses.main) as Json,
    billing_address: (addresses.billingSameAsMain ? null : toJson(addresses.billing)) as Json,
    delivery_addresses: addresses.deliveries.map((delivery) => ({
      ...toJson(delivery), id: delivery.id, name: delivery.name.trim() || null, state_registration: delivery.state_registration.trim() || null, invoice_name: delivery.invoice_name.replace(/\s+/g, " ").trim() || null, is_default: delivery === chosen,
    })) as Json,
  };
}

/**
 * Onde entregar: o local escolhido na venda (`chosen`, com o endereço atual do cadastro ou, se saiu dele,
 * a cópia da venda); sem escolha, a entrega padrão ou, sem nenhuma, o endereço principal.
 */
export function deliveryPlace(row: AddressRow | null | undefined, chosen?: Json | null): CustomerAddress & { name: string } {
  const deliveries = readDeliveries(row?.delivery_addresses);
  const id = asText(asObject(chosen).id);
  if (id === "main" && row) return { ...readAddress(row.address), name: "" };
  if (id) return deliveries.find((item) => item.id === id) ?? { ...readAddress(chosen), name: asText(asObject(chosen).name) };
  return deliveries.find((item) => item.is_default) ?? deliveries[0] ?? { ...readAddress(row?.address), name: "" };
}

/** "Estrada X, 120 · Gleba Y". */
export function streetLine(address: Pick<CustomerAddress, "street" | "number" | "complement">) {
  return [[address.street, address.number].filter(Boolean).join(", "), address.complement].filter(Boolean).join(" · ");
}

export function cityLine(address: Pick<CustomerAddress, "city" | "state">) {
  return [address.city, address.state].filter(Boolean).join("/");
}
