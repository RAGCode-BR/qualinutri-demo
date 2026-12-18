import { useEffect, useRef, useState } from "react";
import { FilePlus2 } from "lucide-react";
import { useNavigate } from "../../app/NavigationContext";
import { useAuth } from "../../app/AuthProvider";
import { useQuoteEditing } from "../../app/QuoteEditingContext";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { EmptyState } from "../../components/EmptyState";
import { failure, Notice, success, type NoticeState } from "../../components/Notice";
import { Panel } from "../../components/Panel";
import { ScrollableTable } from "../../components/ScrollableTable";
import { Select } from "../../components/Select";
import { listCustomers, type CustomerSummary } from "../../services/customerService";
import { advanceQuoteStatus, cancelQuote, duplicateQuote, getQuote, getQuoteSellerName, listQuotes, type SavedQuoteDetail, type SavedQuoteSummary } from "../../services/quoteService";
import { getQuoteShipping, type QuoteShipping } from "../../services/loadService";
import { formatCurrency } from "../../utils/formatters";
import { shippingState } from "../loads/loadModel";
import { canAccessTab } from "../../layouts/AppSidebar";
import { QuotePrint } from "./QuotePrint";
import { ReleasePasswordDialog } from "./ReleasePasswordDialog";
import { quoteRegistration } from "../../demo/erp/ie";
import { quoteCredit } from "../../demo/services/customerCreditService";
import { db } from "../../demo/store/db";
import { releaseCreditWithPassword } from "../../services/releasePasswordService";
import { quoteStatusLabels } from "./quoteStatus";

/** Próximo passo do andamento a partir da situação atual. */
const nextStep: Partial<Record<string, { status: "issued" | "approved"; action: string; done: string }>> = {
  draft: { status: "approved", action: "Confirmar venda", done: "confirmada" },
  issued: { status: "approved", action: "Confirmar venda", done: "confirmada" },
};

/** Só rascunhos e enviados podem ser editados; aprovados ficam fechados. */
const EDITABLE = new Set(["draft", "issued"]);

function formatDate(value: string | null) {
  return value ? new Date(value).toLocaleDateString("pt-BR") : null;
}

function statusDate(quote: SavedQuoteSummary) {
  if (quote.status === "approved") return formatDate(quote.approved_at);
  if (quote.status === "issued") return formatDate(quote.issued_at);
  return null;
}

/** Nota fiscal que o cancelamento da venda cancela junto. */
const authorizedInvoice = (quoteId: string) => db.read().erp.invoices.find((item) => item.quoteId === quoteId && item.status === "autorizada");

type Confirming = { kind: "approve" | "cancel"; quote: SavedQuoteSummary } | null;

export function QuotesPage() {
  const { profile } = useAuth();
  const { openQuoteForEditing } = useQuoteEditing();
  const navigate = useNavigate();
  const canCreate = canAccessTab("calculator", profile);
  const isAdmin = profile?.role === "administrador";
  // O andamento da expedição só aparece para quem vê a página Cargas.
  const showShipping = canAccessTab("loads", profile);
  const [quotes, setQuotes] = useState<SavedQuoteSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<NoticeState>(null);
  const [confirming, setConfirming] = useState<Confirming>(null);
  /** Venda bloqueada pelo crédito, esperando a senha de um administrador para ser confirmada. */
  const [releasing, setReleasing] = useState<{ quote: SavedQuoteSummary; customerId: string; blocks: string[] } | null>(null);
  const [printing, setPrinting] = useState<{ detail: SavedQuoteDetail; sellerName: string | null; nonce: number } | null>(null);
  const [preparingPdfId, setPreparingPdfId] = useState<string | null>(null);
  const [numberSearch, setNumberSearch] = useState("");
  const [searchedNumber, setSearchedNumber] = useState<number | null>(null);
  const [customerFilter, setCustomerFilter] = useState("all");
  const [customers, setCustomers] = useState<CustomerSummary[]>([]);
  const [shipping, setShipping] = useState<Map<string, QuoteShipping>>(new Map());
  const request = useRef(0);
  const hasFilters = searchedNumber !== null || customerFilter !== "all";

  /** O dono da venda ou o administrador mudam situação, editam e cancelam. */
  const canManage = (quote: SavedQuoteSummary) => isAdmin || quote.created_by === profile?.id;

  useEffect(() => {
    listCustomers(true).then(setCustomers).catch(() => setNotice(failure("Não foi possível carregar a lista de clientes do filtro.")));
  }, []);

  // Espera o usuário parar de digitar antes de buscar o número.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const digits = numberSearch.replace(/\D/g, "");
      setSearchedNumber(digits ? Number(digits) : null);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [numberSearch]);

  async function reload() {
    // Só a resposta da busca mais recente é usada.
    const current = ++request.current;
    setLoading(true);
    try {
      const rows = await listQuotes({ number: searchedNumber, customer: customerFilter });
      if (current !== request.current) return;
      setQuotes(rows);
      setLoadError("");
      // Andamento do envio dos aprovados; é só informativo, sem bloquear a lista.
      if (showShipping) void getQuoteShipping(rows.filter((row) => row.status === "approved").map((row) => row.id)).then((map) => {
        if (current === request.current) setShipping(map);
      });
    } catch {
      if (current === request.current) setLoadError("Não foi possível carregar as vendas.");
    } finally {
      if (current === request.current) setLoading(false);
    }
  }
  useEffect(() => { void reload(); }, [searchedNumber, customerFilter]);

  function clearFilters() {
    setNumberSearch("");
    setSearchedNumber(null);
    setCustomerFilter("all");
  }

  async function exportPdf(quote: SavedQuoteSummary) {
    if (preparingPdfId) return;
    setPreparingPdfId(quote.id);
    setNotice(null);
    try {
      const [detail, sellerName] = await Promise.all([getQuote(quote.id), getQuoteSellerName(quote.id)]);
      setPrinting({ detail, sellerName, nonce: Date.now() });
    } catch {
      setNotice(failure(`Não foi possível gerar o PDF da venda #${quote.quote_number}.`));
    } finally {
      setPreparingPdfId(null);
    }
  }

  async function run(action: () => Promise<string>) {
    if (busy) return;
    setBusy(true);
    setNotice(null);
    try {
      setNotice(success(await action()));
      await reload();
    } catch (error) {
      setNotice(failure(error instanceof Error ? error.message : "Não foi possível concluir a operação."));
    } finally {
      setBusy(false);
    }
  }

  function advance(quote: SavedQuoteSummary) {
    if (quote.status === "issued" || quote.status === "draft") {
      setConfirming({ kind: "approve", quote });
      return;
    }
    const step = nextStep[quote.status];
    if (!step) return;
    void run(async () => {
      await advanceQuoteStatus(quote.id, step.status);
      return `Venda #${quote.quote_number} ${step.done}.`;
    });
  }

  function duplicate(quote: SavedQuoteSummary) {
    void run(async () => {
      const saved = await duplicateQuote(quote.id);
      return `Venda #${saved.quote_number} criada como rascunho, a partir do #${quote.quote_number}.`;
    });
  }

  async function confirmAction() {
    if (!confirming) return;
    const { kind, quote } = confirming;
    if (kind === "approve") {
      // Sem IE ativa não há o que liberar: avisa antes de pedir senha.
      const { problem } = quoteRegistration(db.read(), db.read().quotes.find((item) => item.id === quote.id));
      if (problem) throw new Error(`Venda bloqueada. ${problem} Abra a venda em Editar para resolver.`);
    }
    // Crédito bloqueia a venda: quem não é administrador pede a senha de liberação.
    const credit = kind === "approve" && !isAdmin ? quoteCredit(db.read(), quote.id) : null;
    if (credit && credit.blocks.length > 0 && !credit.released) {
      setConfirming(null);
      setReleasing({ quote, customerId: credit.customerId, blocks: credit.blocks });
      return;
    }
    const invoice = kind === "cancel" ? authorizedInvoice(quote.id) : undefined;
    if (kind === "approve") await advanceQuoteStatus(quote.id, "approved");
    else await cancelQuote(quote.id);
    setConfirming(null);
    setNotice(success(kind === "approve" ? `Venda #${quote.quote_number} confirmada.` : `Venda #${quote.quote_number} cancelada${invoice ? `, junto com a NF-e nº ${invoice.number}` : ""}.`));
    await reload();
  }

  const cancelInvoice = confirming?.kind === "cancel" ? authorizedInvoice(confirming.quote.id) : undefined;

  return <>
    <Notice notice={notice} />
    <div className="quote-filters" role="search" aria-label="Buscar vendas">
      <div className="field">
        <label htmlFor="quoteNumberSearch">Número da venda</label>
        <input
          id="quoteNumberSearch"
          type="search"
          inputMode="numeric"
          placeholder="Ex.: 1042"
          maxLength={12}
          value={numberSearch}
          onChange={(event) => setNumberSearch(event.target.value.replace(/[^\d#]/g, ""))}
        />
      </div>
      <div className="field">
        <label htmlFor="quoteCustomerFilter">Cliente</label>
        <Select
          id="quoteCustomerFilter"
          value={customerFilter}
          onChange={setCustomerFilter}
          searchable
          options={[
            { value: "all", label: "Todos os clientes" },
            { value: "none", label: "Sem cliente vinculado" },
            ...customers.map((customer) => ({ value: customer.id, label: `${customer.legal_name}${customer.code ? ` · ${customer.code}` : ""}${customer.active ? "" : " (inativo)"}` })),
          ]}
        />
      </div>
      {hasFilters && <button type="button" className="secondary-button" onClick={clearFilters}>Limpar filtros</button>}
    </div>

    <Panel
      title={hasFilters ? "Vendas encontradas" : "Vendas registradas"}
      description={hasFilters ? "Até 50 vendas mais recentes que atendem à busca." : "Os 50 mais recentes. Use “Nova venda” para montar outro."}
      actions={<>
        {!loading && !loadError && <span className="count-badge">{quotes.length} {quotes.length === 1 ? "venda" : "vendas"}</span>}
        {canCreate && <button type="button" className="primary-button compact-button" onClick={() => navigate("calculator")}><FilePlus2 size={15} aria-hidden="true" />&nbsp;Nova venda</button>}
      </>}
      flush
    >
      {loadError ? (
        <div className="empty-items">
          <p><strong>{loadError}</strong></p>
          <p><button type="button" className="link-button" onClick={() => void reload()}>Tentar novamente</button></p>
        </div>
      ) : loading && quotes.length === 0 ? <p className="panel-loading">Carregando vendas…</p> : quotes.length === 0 ? (
        hasFilters
          ? <EmptyState title="Nenhuma venda encontrada.">Confira o número digitado ou escolha outro cliente.</EmptyState>
          : <EmptyState title="Nenhuma venda salva.">Monte uma venda na Calculadora e clique em “Salvar venda”.</EmptyState>
      ) : <ScrollableTable><table className={`data-table stack-table${loading ? " is-refreshing" : ""}`}>
        <thead><tr><th scope="col">Número</th><th scope="col">Cliente</th><th scope="col">Situação</th><th scope="col" className="numeric">Total</th><th scope="col" className="numeric">Criado em</th><th scope="col"><span className="sr-only">Ações</span></th></tr></thead>
        <tbody>{quotes.map((quote) => {
          const manageable = canManage(quote);
          const step = manageable ? nextStep[quote.status] : undefined;
          const date = statusDate(quote);
          const sent = quote.status === "approved" ? shippingState(shipping.get(quote.id)) : null;
          return <tr key={quote.id}>
            <td className="strong cell-primary">#{quote.quote_number}</td>
            <td data-label="Cliente">{quote.customer_name_snapshot || <span className="muted-cell">Sem cliente</span>}</td>
            <td className="nowrap-cell" data-label="Situação">
              <span className="cell-value">
                <span className={`status-badge is-${quote.status}`}>{quoteStatusLabels[quote.status] ?? quote.status}</span>
                {date && <span className="cell-sub">em {date}</span>}
                {sent && <span className={`status-badge ${sent.badge} shipping-badge`}>{sent.label}</span>}
              </span>
            </td>
            <td className="numeric strong" data-label="Total">{formatCurrency(Number(quote.grand_total))}</td>
            <td className="numeric" data-label="Criado em">{formatDate(quote.created_at)}</td>
            <td className="action-cell">
              {step && <button type="button" className="row-button is-primary" disabled={busy} onClick={() => advance(quote)}>{step.action}<span className="sr-only"> venda {quote.quote_number}</span></button>}
              {manageable && EDITABLE.has(quote.status) && <button type="button" className="row-button" disabled={busy} onClick={() => openQuoteForEditing(quote.id)}>Editar<span className="sr-only"> venda {quote.quote_number}</span></button>}
              <button type="button" className="row-button" disabled={busy} onClick={() => duplicate(quote)}>Duplicar<span className="sr-only"> venda {quote.quote_number}</span></button>
              {<button type="button" className="row-button" disabled={preparingPdfId !== null} onClick={() => void exportPdf(quote)}>{preparingPdfId === quote.id ? "Gerando…" : "Ver / imprimir nota"}<span className="sr-only"> venda {quote.quote_number}</span></button>}
              {manageable && quote.status !== "cancelled" && <button type="button" className="row-button is-danger" disabled={busy} onClick={() => setConfirming({ kind: "cancel", quote })}>Cancelar<span className="sr-only"> venda {quote.quote_number}</span></button>}
            </td>
          </tr>;
        })}</tbody>
      </table></ScrollableTable>}
    </Panel>

    {printing && <QuotePrint key={printing.nonce} detail={printing.detail} sellerName={printing.sellerName} onDone={() => setPrinting(null)} />}

    {confirming?.kind === "approve" && (
      <ConfirmDialog
        title={`Confirmar a venda #${confirming.quote.quote_number}?`}
        description="A confirmação registra a venda e desconta os produtos com saldo cadastrado. Depois, a venda não pode ser editada; o cancelamento devolve o estoque."
        confirmLabel="Confirmar venda"
        cancelLabel="Voltar"
        onConfirm={confirmAction}
        onClose={() => setConfirming(null)}
      />
    )}
    {releasing && (
      <ReleasePasswordDialog
        title="Liberar venda bloqueada"
        reasons={releasing.blocks}
        summary={<>Venda #{releasing.quote.quote_number}: <strong>{formatCurrency(Number(releasing.quote.grand_total))}</strong>. A liberação vale para esta venda só.</>}
        submitLabel="Liberar e confirmar"
        onClose={() => setReleasing(null)}
        onSubmit={async (adminId, password) => {
          const { quote, customerId } = releasing;
          await releaseCreditWithPassword({ customerId, adminId, password });
          setReleasing(null);
          // A liberação já vale: se a confirmação falhar por outro motivo (estoque), o aviso fica na página.
          await run(async () => {
            await advanceQuoteStatus(quote.id, "approved");
            return `Venda #${quote.quote_number} liberada e confirmada.`;
          });
        }}
      />
    )}
    {confirming?.kind === "cancel" && (
      <ConfirmDialog
        title={`Cancelar a venda #${confirming.quote.quote_number}?`}
        description={`O cancelamento é definitivo.${cancelInvoice ? ` A NF-e nº ${cancelInvoice.number} desta venda também será cancelada.` : ""} A venda continua na lista como cancelada, e você pode duplicá-la se precisar refazer.`}
        confirmLabel="Cancelar venda"
        cancelLabel="Voltar"
        danger
        onConfirm={confirmAction}
        onClose={() => setConfirming(null)}
      />
    )}
  </>;
}
