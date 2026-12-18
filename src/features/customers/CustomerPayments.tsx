import { useMemo, useState } from "react";
import { useDemoTables } from "../../demo/app/useDemoTables";
import { customerPayments, type CustomerPayment } from "../../demo/services/customerPaymentsService";
import { formatCurrency } from "../../utils/formatters";

const SHOWN = 10;
const formatDate = (value: string) => value.split("-").reverse().join("/");
const days = (count: number) => `${count} ${count === 1 ? "dia" : "dias"}`;

function Payment({ payment }: { payment: CustomerPayment }) {
  const { method, account, by, clearing, dueDate } = payment;
  return <li>
    <div>
      <strong>{formatDate(payment.date)} · {[method, account].filter(Boolean).join(" · ") || (by ? "Forma não informada" : "Pagamento de exemplo")}</strong>
      <span className="cell-sub">{[payment.document, dueDate && `vencimento ${formatDate(dueDate)}`, by && `recebido por ${by}`].filter(Boolean).join(" · ")}</span>
      {clearing && <span className="cell-sub">{clearing.cleared === clearing.total ? "Compensado" : clearing.total === 1 ? "A compensar" : `${clearing.cleared} de ${clearing.total} parcelas compensadas`}</span>}
      {payment.note && <p>{payment.note}</p>}
    </div>
    <div className="detail-actions">
      <span><span className="strong">{formatCurrency(payment.received)}</span>{Math.abs(payment.received - payment.original) >= 0.01 && <span className="cell-sub">parcela de {formatCurrency(payment.original)}</span>}</span>
      {payment.saleCancelled ? <span className="status-badge is-cancelled">Venda cancelada</span>
        : payment.daysLate > 0 ? <span className="status-badge is-cancelled">{days(payment.daysLate)} de atraso</span>
          : <span className="status-badge is-approved">No prazo</span>}
    </div>
  </li>;
}

/** Quando, como e em qual caixa ou banco o cliente pagou. */
export function CustomerPaymentsDetails({ customerId }: { customerId: string }) {
  const tables = useDemoTables();
  const { payments, total, late, discounted } = useMemo(() => customerPayments(tables, customerId), [tables, customerId]);
  const [all, setAll] = useState(false);
  return <section className="detail-section" aria-labelledby="detailPayments">
    <h3 id="detailPayments">Histórico de pagamentos</h3>
    {payments.length === 0 ? <p className="muted">Nenhum pagamento registrado.</p> : <>
      <p className="field-hint">{payments.length} {payments.length === 1 ? "pagamento" : "pagamentos"}, somando {formatCurrency(total)}. {late ? `${late} com atraso.` : "Nenhum com atraso."}</p>
      <ul className="detail-list">{(all ? payments : payments.slice(0, SHOWN)).map((payment) => <Payment key={payment.key} payment={payment} />)}</ul>
      {payments.length > SHOWN && <button type="button" className="link-button" aria-expanded={all} onClick={() => setAll(!all)}>{all ? "Mostrar só os mais recentes" : `Ver todos (${payments.length})`}</button>}
    </>}
    {discounted > 0 && <p className="field-hint">{discounted === 1 ? "1 parcela vencida foi descontada" : `${discounted} parcelas vencidas foram descontadas`} no banco: quem recebe do cliente é o banco, e o pagamento não aparece aqui.</p>}
  </section>;
}
