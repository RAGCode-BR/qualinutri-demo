import { Select } from "../../components/Select";
import { useDemoTables } from "../../demo/app/useDemoTables";
import { ieRecord, saleRegistration } from "../../demo/erp/ie";
import { cityLine, streetLine } from "../../domain/customers/addresses";
import { invoiceNameFor } from "../../domain/customers/invoiceName";
import type { SalePlace } from "../../domain/customers/stateRegistration";
import { IeSituationLine } from "../customers/IeSituation";

const placeLabel = (place: SalePlace) => [place.name || (place.id === "main" ? "Endereço principal" : streetLine(place) || "Local sem nome"), cityLine(place), place.ie ? `IE ${place.ie}` : "sem IE"].filter(Boolean).join(" · ");

/** Propriedade da venda: define onde entregar e a IE da nota, que precisa estar ativa. */
export function SaleRegistration({ customerId, placeId, onChange }: { customerId: string; placeId: string | null | undefined; onChange: (placeId: string) => void }) {
  const tables = useDemoTables();
  const { places, place, problem } = saleRegistration(tables, customerId, placeId);
  if (!places.length) return null;
  const pending = problem !== null && place?.ie && !ieRecord(tables, customerId, place.ie);
  const customer = tables.customers.find((item) => item.id === customerId);
  return <div className="sale-registration">
    {(places.length > 1 || !place) && <div className="field">
      <label htmlFor="salePlace">Propriedade da venda (entrega e IE da nota)</label>
      <Select id="salePlace" value={place?.id ?? ""} onChange={onChange} options={[...(place ? [] : [{ value: "", label: "Escolha a propriedade" }]), ...places.map((item) => ({ value: item.id, label: placeLabel(item) }))]} />
    </div>}
    {place && customer && <p className="field-hint sale-invoice-name">Sai na nota como: <strong>{invoiceNameFor(customer, { id: place.id })}</strong></p>}
    {problem ? <div className="sale-credit" role="status">
      <strong>Venda bloqueada</strong>
      <p>{problem}{pending && " Consulte e informe a situação que aparecer."}</p>
      {place?.ie && <IeSituationLine customerId={customerId} ie={place.ie} />}
    </div> : place?.ie && <IeSituationLine customerId={customerId} ie={place.ie} />}
  </div>;
}
