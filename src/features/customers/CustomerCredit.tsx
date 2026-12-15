import { useEffect, useState } from "react";
import { useDemoTables } from "../../demo/app/useDemoTables";
import { cancelRelease, customerPosition, releaseNextSale, saleRelease } from "../../demo/services/customerCreditService";
import { CREDIT_RISKS, currentConcept, DUE_TYPES, nextReview, PROTEST_OPTIONS, WEEKDAYS } from "../../domain/customers/credit";
import { optionLabel } from "../../domain/customers/identification";
import { LimitHistory } from "./LimitSuggestion";
import { listCustomers, type CustomerSummary } from "../../services/customerService";
import { formatCurrency } from "../../utils/formatters";

const formatDate = (value: string | null | undefined) => value ? value.split("-").reverse().join("/") : "";
const formatMoment = (value: string) => new Date(value).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });

type Fact = readonly [string, string | null | undefined];

function Facts({ facts }: { facts: readonly Fact[] }) {
  return <dl className="customer-facts">{facts.filter(([, value]) => Boolean(value)).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>;
}

/** O que o cliente deve, quanto resta do limite e o último movimento. */
export function CustomerPositionFacts({ customerId }: { customerId: string }) {
  const position = customerPosition(useDemoTables(), customerId);
  return <Facts facts={[
    ["Conceito hoje", currentConcept(position.credit, position)],
    ["Em aberto", formatCurrency(position.openAmount)],
    ["Em atraso", position.lateTitles ? `${formatCurrency(position.lateAmount)} · ${position.maxLate} ${position.maxLate === 1 ? "dia" : "dias"}` : "Nada em atraso"],
    ["Limite disponível", position.available === null ? "Sem limite definido" : formatCurrency(position.available)],
    ["Última venda", position.lastSale ? `${formatDate(position.lastSale.date)} · ${position.lastSale.document.replace("Venda ", "")} · ${formatCurrency(position.lastSale.amount)}` : "Nenhuma"],
    ["Último movimento", position.lastMovement ? `${formatDate(position.lastMovement.date)} · ${position.lastMovement.document} · ${formatCurrency(position.lastMovement.amount)}` : "Nenhum"],
  ]} />;
}

/** Libera uma única venda bloqueada e mostra quem liberou por último. Vale na hora, sem salvar o cadastro. */
export function SaleReleaseBox({ customerId }: { customerId: string }) {
  const release = saleRelease(useDemoTables(), customerId);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function run(action: (id: string) => Promise<void>) {
    setBusy(true);
    setError("");
    try { await action(customerId); } catch (failure) { setError(failure instanceof Error ? failure.message : "Não foi possível alterar a liberação."); }
    setBusy(false);
  }

  return <div className="credit-release">
    <p role="status">{release.open ? <><strong>Próxima venda liberada</strong> por {release.by ?? "administrador"}, {formatMoment(release.at!)}.</>
      : release.at && release.quoteNumber ? <>Última liberação: {release.by ?? "administrador"}, {formatMoment(release.at)}, usada na venda #{release.quoteNumber}.</>
        : "Nenhuma liberação em aberto."}</p>
    <button type="button" className="secondary-button compact-secondary" disabled={busy} onClick={() => void run(release.open ? cancelRelease : releaseNextSale)}>{release.open ? "Cancelar liberação" : "Liberar uma venda"}</button>
    {error && <p className="field-error" role="alert">{error}</p>}
  </div>;
}

/** Bloco "Confidencial" da ficha do cliente. */
export function CustomerCreditDetails({ customerId }: { customerId: string }) {
  const { credit } = customerPosition(useDemoTables(), customerId);
  const [customers, setCustomers] = useState<CustomerSummary[]>([]);
  const linked = Boolean(credit.guarantor_id || credit.payer_id);
  useEffect(() => { if (linked) listCustomers(true).then(setCustomers).catch(() => undefined); }, [linked]);
  const nameOf = (id: string) => id && (customers.find((item) => item.id === id)?.legal_name ?? "Carregando…");
  const percent = (value: string) => value && `${value}%`;
  const review = nextReview(credit.reviewed_on);
  const options = [
    credit.always_released && "Venda sempre liberada", credit.skip_overdue && "Não verificar parcelas em atraso", credit.cash_only && "Vender somente à vista",
    credit.no_collection && "Não enviar cobrança", credit.no_anticipation_discount && "Não considerar desconto por antecipação",
  ].filter(Boolean).join(", ");
  return <section className="detail-section" aria-labelledby="detailCredit">
    <h3 id="detailCredit">Confidencial</h3>
    <CustomerPositionFacts customerId={customerId} />
    <Facts facts={[
      ["Limite de crédito", credit.limit && `R$ ${credit.limit}`],
      ["Renda anual no imposto de renda", credit.annual_income && `R$ ${credit.annual_income}`],
      ["Valor das terras", credit.land_value && `R$ ${credit.land_value}`],
      ["Valor do gado", credit.cattle_value && `R$ ${credit.cattle_value}`],
      ["Classificação de risco", optionLabel(CREDIT_RISKS, credit.risk)],
      ["Recadastro", formatDate(credit.reviewed_on) && `${formatDate(credit.reviewed_on)} · reavaliar em ${formatDate(review)}`],
      ["Dias de tolerância", credit.block_days],
      ["Opções", options],
      ["Cliente avalista", nameOf(credit.guarantor_id)],
      ["Cliente financeiro", nameOf(credit.payer_id)],
      ["Filial", credit.branch],
      ["Desconto máximo", percent(credit.max_discount)],
      ["Desconto fixo", percent(credit.fixed_discount)],
      ["Desconto no boleto", percent(credit.boleto_discount)],
      ["Margem de lucro", percent(credit.profit_margin)],
      ["Vencimento", credit.due_type === "normal" ? "" : credit.due_type === "dia" ? `Todo dia ${credit.due_day}` : optionLabel(WEEKDAYS, credit.due_weekday) ?? optionLabel(DUE_TYPES, credit.due_type)],
      ["Protestar boleto", optionLabel(PROTEST_OPTIONS, credit.protest)],
      ["Observação confidencial", credit.note],
    ]} />
    <LimitHistory customerId={customerId} />
  </section>;
}
