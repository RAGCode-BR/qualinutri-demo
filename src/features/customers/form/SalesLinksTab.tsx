import { useEffect, useState } from "react";
import { useCommercialData } from "../../../app/CommercialDataProvider";
import { Select, type SelectOption } from "../../../components/Select";
import { COLLECTORS, PAYMENT_MODES, type CustomerSalesLinks, type SalesLinkField, type SuggestedLink } from "../../../domain/customers/salesLinks";
import { hasPaymentModeChoice } from "../../../domain/payment/paymentTerm";
import type { CustomerSuggestions } from "../../../services/customerService";
import { listSellers, type Seller } from "../../../services/visitService";
import { FormField } from "./FormField";

type Props = {
  value: CustomerSalesLinks;
  onChange: (change: Partial<CustomerSalesLinks>) => void;
  errors: Partial<Record<SalesLinkField, string>>;
  suggestions: CustomerSuggestions["links"];
  canSetSeller: boolean;
};

export const salesLinkFieldId = (field: SalesLinkField) => `customer-link-${field}`;

const NONE: SelectOption = { value: "", label: "Nenhum" };
/** O que já está gravado continua visível mesmo depois de sair da lista. */
const withSaved = (options: SelectOption[], saved: string, label: string): SelectOption[] => saved && !options.some((item) => item.value === saved) ? [{ value: saved, label }, ...options] : options;

export function SalesLinksTab({ value, onChange, errors, suggestions, canSetSeller }: Props) {
  const { data } = useCommercialData();
  const [sellers, setSellers] = useState<Seller[] | null>(null);
  useEffect(() => { listSellers().then(setSellers).catch(() => undefined); }, []);

  const sellerOptions = (sellers ?? []).map((seller) => ({ value: seller.id, label: seller.name }));
  const hasChoice = hasPaymentModeChoice(value.payment_term);

  const select = (name: SalesLinkField, label: string, options: SelectOption[], hint?: string, disabled = false) => (
    <FormField id={salesLinkFieldId(name)} label={label} error={errors[name]} hint={hint} className="span-2">
      {({ id, "aria-describedby": describedBy }) => <Select id={id} aria-describedby={describedBy} disabled={disabled} value={value[name]} onChange={(next) => onChange({ [name]: next })} options={options} />}
    </FormField>
  );
  const text = (name: SuggestedLink, label: string, hint?: string) => (
    <FormField id={salesLinkFieldId(name)} label={label} error={errors[name]} hint={hint} className="span-2">
      {(props) => <>
        <input {...props} list={`${props.id}-list`} autoComplete="off" maxLength={120} value={value[name]} onChange={(event) => onChange({ [name]: event.target.value })} />
        <datalist id={`${props.id}-list`}>{suggestions[name].map((option) => <option key={option} value={option} />)}</datalist>
      </>}
    </FormField>
  );
  const unknownSeller = sellers ? "Vendedor inativo" : "Carregando…";

  return <>
    <section aria-labelledby="linksSellerTitle">
      <h3 id="linksSellerTitle" className="customer-block-title">Vendedor</h3>
      <div className="customer-grid">
        {select("seller_id", "Vendedor fixo", withSaved([NONE, ...sellerOptions], value.seller_id, unknownSeller), canSetSeller ? "Toda venda deste cliente sai no nome dessa pessoa, mesmo feita por outro usuário." : "Só administradores podem trocar.", !canSetSeller)}
        {select("second_seller_id", "Vendedor 2", withSaved([NONE, ...sellerOptions], value.second_seller_id, unknownSeller), canSetSeller ? "Opcional. Os vendedores são os usuários cadastrados em Gestão." : undefined, !canSetSeller)}
      </div>
    </section>

    <section aria-labelledby="linksPaymentTitle" className="customer-block">
      <h3 id="linksPaymentTitle" className="customer-block-title">Pagamento</h3>
      <div className="customer-grid">
        {select("payment_term", "Condição de pagamento", withSaved([{ value: "", label: "Nenhuma" }, ...data.paymentTermLabels.map((term) => ({ value: term, label: term }))], value.payment_term, `${value.payment_term} (fora da tabela atual)`), "Já vem preenchida na venda; o vendedor ainda pode trocar.")}
        {select("payment_mode", "Forma", [{ value: "", label: "Escolher na venda" }, ...PAYMENT_MODES], hasChoice ? undefined : "Só para condições que podem ser parceladas ou diretas.", !hasChoice)}
        {select("collector", "Portador", [NONE, ...COLLECTORS], "Banco ou carteira que cobra os títulos deste cliente.")}
        {text("cost_center", "Centro de custos")}
      </div>
    </section>

    <section aria-labelledby="linksOtherTitle" className="customer-block">
      <h3 id="linksOtherTitle" className="customer-block-title">Atendimento e tabela</h3>
      <div className="customer-grid">
        {text("carrier", "Transportadora")}
        {text("veterinarian", "Veterinário")}
        {/* Pasta de visita: desativada até a empresa definir o uso. O que já foi gravado continua guardado. */}
        {text("price_table", "Tabela de preço", "O sistema usa uma tabela só por enquanto; o nome fica guardado.")}
      </div>
    </section>
  </>;
}
