import { saleTermsText } from "../../domain/quotes/saleTerms";
import { placeLine } from "../../domain/customers/stateRegistration";
import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import logoUrl from "../../assets/qualinutri-logo.svg";
import type { SavedQuoteDetail } from "../../services/quoteService";
import { formatCurrency, formatNumber, formatPercentage } from "../../utils/formatters";
import { guessDocumentKind } from "../../domain/documents/brazilianDocument";
import { calculateOrderWeight } from "../../domain/order/orderWeight";
import { describePaymentTerm, paymentTermCondition } from "../../domain/payment/paymentTerm";

type QuotePrintProps = {
  detail: SavedQuoteDetail;
  sellerName: string | null;
  /** Chamado depois que a janela de impressão fecha. */
  onDone: () => void;
};

const company = {
  name: "Qualinutri Ind. Com. de Nutrição Animal Ltda",
  address: "Av. Rio Arinos, 3881 S, Juara, MT",
};

const loadTypeLabels: Record<string, string> = { fractional: "carga fracionada", closed: "carga fechada" };

/**
 * Monta a venda formatado para A4 fora da árvore do app e abre a janela de
 * impressão do navegador, onde o usuário escolhe "Salvar como PDF". O título da
 * página vira o nome sugerido do arquivo.
 */
export function QuotePrint({ detail, sellerName, onDone }: QuotePrintProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const { quote, items } = detail;
  const placeName = placeLine(quote.delivery_place);
  const terms = saleTermsText(quote);
  const paymentMode = quote.payment_mode === "installments" || quote.payment_mode === "single" ? quote.payment_mode : null;
  // O prazo é da venda inteiro: sai uma vez nas condições. Venda antigo com
  // prazos diferentes entre os produtos continua mostrando o prazo em cada linha.
  const termLabels = [...new Set(items.map((item) => item.payment_term_snapshot).filter((label): label is string => Boolean(label)))];
  const singleTerm = termLabels.length === 1 ? termLabels[0] : null;

  useEffect(() => {
    const previousTitle = document.title;
    let active = true;
    const restore = () => {
      active = false;
      document.title = previousTitle;
      document.body.classList.remove("is-printing");
      window.removeEventListener("afterprint", handleAfterPrint);
    };
    function handleAfterPrint() {
      restore();
      onDone();
    }

    document.title = `Venda-${quote.quote_number}`;
    document.body.classList.add("is-printing");
    window.addEventListener("afterprint", handleAfterPrint);

    const images = Array.from(rootRef.current?.querySelectorAll("img") ?? []);
    Promise.all(images.map((image) => image.decode().catch(() => undefined))).then(() => {
      if (active) window.print();
    });

    return restore;
    // Imprime uma vez por venda aberto.
  }, [quote.id]);

  // Mesma conta da Calculadora: sacas × peso da saca gravado em cada item.
  const { weightKg: totalWeight } = calculateOrderWeight(items.map((item) => ({ quantity: item.quantity, weightKg: Number(item.weight_kg_snapshot) })));
  const createdAt = new Date(quote.created_at).toLocaleDateString("pt-BR");
  const freight = quote.freight_table_name_snapshot
    ? [quote.freight_table_name_snapshot, quote.freight_zone_snapshot, quote.load_type_snapshot ? loadTypeLabels[quote.load_type_snapshot] : null].filter(Boolean).join(", ")
    : "Não incluído";
  const handling = Number(quote.handling_total) > 0
    ? `${formatCurrency(Number(quote.handling_rate_per_ton_snapshot))} por tonelada`
    : "Não incluída";

  return createPortal(
    <div className="print-root" ref={rootRef}>
      <article className="quote-doc">
        <header className="quote-doc-header">
          <img src={logoUrl} alt="Qualinutri Nutrição Animal" />
          <div className="quote-doc-number">
            <span>Nota de venda · sem valor fiscal</span>
            <strong>nº {quote.quote_number}</strong>
            <span>{createdAt}</span>
          </div>
        </header>
        <p className="quote-doc-company">{company.name}, {company.address}.</p>

        {quote.status === "cancelled" && <p className="quote-doc-strong">VENDA CANCELADA</p>}
      {quote.status === "draft" && <p className="quote-doc-strong">RASCUNHO — venda ainda não confirmada</p>}
      <section className="quote-doc-parties">
          <div>
            <h2>Cliente</h2>
            <p className="quote-doc-strong">{quote.customer_name_snapshot || "Não informado"}</p>
            {quote.customer_document_snapshot && <p>{guessDocumentKind(quote.customer_document_snapshot) === "cpf" ? "CPF" : "CNPJ"} {quote.customer_document_snapshot}</p>}{quote.state_registration_snapshot && <p>IE {quote.state_registration_snapshot}</p>}{placeName && <p>Entrega: {placeName}</p>}
          </div>
          <div>
            <h2>Vendedor</h2>
            <p className="quote-doc-strong">{sellerName || "Equipe comercial Qualinutri"}</p>
          </div>
        </section>

        <table className="quote-doc-items">
          <thead>
            <tr>
              <th scope="col">Produto</th>
              <th scope="col" className="numeric">Quantidade</th>
              <th scope="col" className="numeric">Preço de tabela</th>
              <th scope="col" className="numeric">Desconto</th>
              <th scope="col" className="numeric">Preço final</th>
              <th scope="col" className="numeric">Subtotal</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.id}>
                <td>
                  <span className="quote-doc-strong">{item.product_name_snapshot}</span>
                  <span className="quote-doc-sub">
                    {[!singleTerm && item.payment_term_snapshot ? describePaymentTerm(item.payment_term_snapshot, paymentMode) : null, `${item.unit_snapshot ?? "SC"}${Number(item.weight_kg_snapshot) ? ` · ${formatNumber(Number(item.weight_kg_snapshot))} kg por unidade` : " · Peso não informado"}`, `${formatNumber(item.quantity * Number(item.weight_kg_snapshot))} kg`].filter(Boolean).join(", ")}
                  </span>
                </td>
                <td className="numeric">{formatNumber(item.quantity)} {item.unit_snapshot ?? "SC"}</td>
                <td className="numeric">{formatCurrency(Number(item.table_unit_price))}</td>
                <td className="numeric">{formatPercentage(Number(item.total_discount_percentage))}</td>
                <td className="numeric">{formatCurrency(Number(item.final_unit_price))}</td>
                <td className="numeric quote-doc-strong">{formatCurrency(Number(item.product_subtotal))}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <section className="quote-doc-bottom">
          <dl className="quote-doc-conditions">
            {terms.saleType && <div><dt>Tipo de venda</dt><dd>{terms.saleType}</dd></div>}
            {singleTerm && <div><dt>Prazo de pagamento</dt><dd>{paymentTermCondition(singleTerm, paymentMode)}</dd></div>}
            <div><dt>Quantidade</dt><dd>{Object.entries(items.reduce<Record<string,number>>((a,i)=>{const u=i.unit_snapshot ?? "SC";a[u]=(a[u]??0)+i.quantity;return a;},{})).map(([u,n])=>`${formatNumber(n)} ${u}`).join(" · ")}</dd></div>
            <div><dt>Frete</dt><dd>{freight}</dd></div>
            {terms.freightPayer && <div><dt>Frete por conta de</dt><dd>{terms.freightPayer}</dd></div>}
            <div><dt>Chapa (carga e descarga)</dt><dd>{handling}</dd></div>
            <div><dt>Pagamento antecipado</dt><dd>{quote.anticipated_payment ? `Sim, com desconto adicional de ${formatPercentage(Number(quote.anticipated_discount_percentage))}` : "Não"}</dd></div>
          </dl>

          <dl className="quote-doc-totals">
            <div><dt>Subtotal dos produtos</dt><dd>{formatCurrency(Number(quote.product_subtotal))}</dd></div>
            <div><dt>Frete</dt><dd>{formatCurrency(Number(quote.freight_total))}</dd></div>
            <div><dt>Chapa</dt><dd>{formatCurrency(Number(quote.handling_total))}</dd></div>
            {terms.expense > 0 && <div><dt>{terms.expenseLabel}</dt><dd>{formatCurrency(terms.expense)}</dd></div>}
            <div className="quote-doc-grand"><dt>Total da venda</dt><dd>{formatCurrency(Number(quote.grand_total))}</dd></div>
            <div className="quote-doc-saving"><dt>Desconto concedido</dt><dd>{formatCurrency(Number(quote.economy_total))}</dd></div>
          </dl>
        </section>

        {quote.notes && (
          <section className="quote-doc-notes">
            <h2>Observações</h2>
            <p>{quote.notes}</p>
          </section>
        )}

        <section className="quote-doc-weight" aria-label="Peso da carga">
          <span>Peso conhecido da carga</span>
          <strong>{formatNumber(totalWeight)} kg</strong>
          <span>{formatNumber(Math.round(totalWeight) / 1000)} t · {Object.entries(items.reduce<Record<string,number>>((a,i)=>{const u=i.unit_snapshot ?? "SC";a[u]=(a[u]??0)+i.quantity;return a;},{})).map(([u,n])=>`${formatNumber(n)} ${u}`).join(" · ")} · {items.length} {items.length === 1 ? "produto" : "produtos"}</span>
        </section>

        <footer className="quote-doc-footer">
          Documento de venda sem valor fiscal. Confira produtos, quantidades e dados do cliente.
        </footer>
      </article>
    </div>,
    document.body,
  );
}
