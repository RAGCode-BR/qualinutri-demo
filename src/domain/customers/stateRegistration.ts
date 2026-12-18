import type { Json } from "../../types/database.types";
import { cityLine, readAddress, readDeliveries, streetLine, type AddressRow, type CustomerAddress } from "./addresses";

/** Inscrição estadual (IE) na venda: só compra quem tem a IE ativa, sem exceção. */

export const IE_SITUATIONS = [
  { value: "ativa", label: "Ativa" },
  { value: "suspensa", label: "Suspensa" },
  { value: "baixada", label: "Baixada" },
] as const;
export type IeSituation = typeof IE_SITUATIONS[number]["value"];

export const SINTEGRA_URL = "http://www.sintegra.gov.br/";

/** Id do endereço principal quando ele é o local da venda. */
export const MAIN_PLACE = "main";

/** Onde a venda é entregue e a IE que vai na nota dela. */
export type SalePlace = CustomerAddress & { id: string; name: string; ie: string | null };

export const sameIe = (a: string | null | undefined, b: string | null | undefined) => {
  const digits = (value: string | null | undefined) => (value ?? "").replace(/\D/g, "");
  return digits(a) !== "" && digits(a) === digits(b);
};

/** Locais que a venda pode usar, com o padrão primeiro. A propriedade sem IE própria usa a principal. */
export function salePlaces(customer: AddressRow, mainIe: string | null): SalePlace[] {
  const deliveries = readDeliveries(customer.delivery_addresses);
  const places = deliveries.map(({ state_registration, is_default, ...delivery }) => ({ place: { ...delivery, ie: state_registration || mainIe }, is_default }))
    .sort((a, b) => Number(b.is_default) - Number(a.is_default)).map((item) => item.place);
  if (!places.length || mainIe) places.push({ ...readAddress(customer.address), id: MAIN_PLACE, name: "", invoice_name: "", ie: mainIe });
  return places;
}

export const placeId = (saved: Json | null | undefined) =>
  saved && typeof saved === "object" && !Array.isArray(saved) && typeof saved.id === "string" ? saved.id : null;

/** Cópia do local gravada na venda: vale mesmo que ele saia do cadastro depois. */
export function placeSnapshot({ ie: _ie, ...place }: SalePlace): Json {
  return place;
}

/** Por que a IE impede a venda; null quando está ativa. */
export function registrationProblem(place: SalePlace | undefined, situation: IeSituation | null, indicator: string | null | undefined): string | null {
  if (!place) return "O local de entrega desta venda saiu do cadastro do cliente. Escolha outro.";
  if (!place.ie) return indicator === "isento" || indicator === "nao_contribuinte"
    ? "Cliente sem inscrição estadual (isento ou não contribuinte): só vendemos com IE ativa."
    : "Cliente sem inscrição estadual (IE) no cadastro. Complete o cadastro para vender.";
  if (!situation) return `A situação da IE ${place.ie} ainda não foi conferida no SINTEGRA.`;
  return situation === "ativa" ? null : `A IE ${place.ie} está ${situation} no SINTEGRA.`;
}

/** "Sítio Boa Vista · Juara/MT"; vazio quando é o endereço principal. */
export function placeLine(saved: Json | null | undefined): string {
  if (!placeId(saved) || placeId(saved) === MAIN_PLACE) return "";
  const { name } = saved as { name?: Json };
  const address = readAddress(saved);
  return [typeof name === "string" ? name : "", streetLine(address), cityLine(address)].filter(Boolean).join(" · ");
}
