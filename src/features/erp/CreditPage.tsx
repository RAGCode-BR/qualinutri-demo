import { useEffect, useMemo, useState } from "react";
import { FilePlus2, FileText, SlidersHorizontal, Maximize2, MessageCircle, Paperclip, Search, Send, ShieldCheck } from "lucide-react";
import { useNavigate } from "../../app/NavigationContext";
import { clearCreditCustomer, createThread, peekCreditCustomer, requestThread } from "../../demo/chat/service";
import { useQuoteEditing } from "../../app/QuoteEditingContext";
import { useDemoTables } from "../../demo/app/useDemoTables";
import { customerScore } from "../../demo/erp/finance";
import { LimitPolicyDialog, LimitReview } from "../customers/LimitSuggestion";
import { cleanWorkspaceEnabled } from "../../demo/store/mode";
import { customerPosition, customersToReview, customerSuggestion } from "../../demo/services/customerCreditService";
import { currentConcept } from "../../domain/customers/credit";
import { customerIe } from "../../demo/erp/ie";
import { requestApproval, sendChat } from "../../demo/erp/service";
import { addCustomerDocuments, filesNotice, listCustomerDocuments, loadCustomerDocuments, type CustomerDocument } from "../../demo/services/customerDocumentService";
import { useAuth } from "../../app/AuthProvider";
import { can } from "../../domain/access/permissions";
import { today } from "../../demo/store/ids";
import type { DemoTables } from "../../demo/store/types";
import { BarList } from "../../components/demo/Charts";
import { Sheet } from "../../components/demo/DetailSheets";
import { Ring } from "../checklist/shared";
import { CustomerFileDialog, FileThumb } from "../customers/CustomerFiles";
import { Chip, dateBr, money } from "./shared";
import { FileDropZone } from "../../components/demo/FileDropZone";

const levelTone = { verde: "good", amarelo: "warn", vermelho: "bad" } as const;

function normalize(text: string) {
  return text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

export function CreditPage() {
  const tables = useDemoTables();
  const now = today();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | "vermelho" | "amarelo" | "review">("all");
  const { profile } = useAuth();
  const canLimit = can(profile, "customers.creditLimit");
  const [editingRule, setEditingRule] = useState(false);
  const toReview = useMemo(() => canLimit ? customersToReview(tables) : new Set<string>(), [tables, canLimit]);
  const scored = useMemo(() => tables.customers.filter((customer) => customer.active).map((customer) => ({ customer, score: customerScore(tables, customer.id, now) })), [tables]); // eslint-disable-line react-hooks/exhaustive-deps
  const list = scored
    .filter((row) => filter === "all" || (filter === "review" ? toReview.has(row.customer.id) : row.score.level === filter))
    .filter((row) => !query || normalize(`${row.customer.legal_name} ${row.customer.document ?? ""}`).includes(normalize(query)))
    .sort((a, b) => a.score.score - b.score.score);
  // Vindo de uma conversa ("Abrir cliente 360°"), já abre no cliente dela.
  const [selectedId, setSelectedId] = useState<string | null>(() => peekCreditCustomer() ?? list[0]?.customer.id ?? null);
  useEffect(() => { clearCreditCustomer(); }, []);
  const counts = { vermelho: scored.filter((row) => row.score.level === "vermelho").length, amarelo: scored.filter((row) => row.score.level === "amarelo").length };

  return (
    <div className="credit">
      <aside className="dash-card credit-list">
        <label className="drawer-search"><Search size={16} aria-hidden="true" /><input type="search" placeholder="Buscar cliente ou CPF/CNPJ" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
        <div className="segmented-glass ck-seg" role="radiogroup" aria-label="Risco">
          <button type="button" role="radio" aria-checked={filter === "all"} onClick={() => setFilter("all")}>Todos</button>
          <button type="button" role="radio" aria-checked={filter === "vermelho"} onClick={() => setFilter("vermelho")}>Vermelho {counts.vermelho}</button>
          <button type="button" role="radio" aria-checked={filter === "amarelo"} onClick={() => setFilter("amarelo")}>Atenção {counts.amarelo}</button>
        </div>
        {canLimit && <div className="credit-tools">
          <button type="button" className="secondary-button compact-secondary" aria-pressed={filter === "review"} onClick={() => setFilter(filter === "review" ? "all" : "review")}>{filter === "review" ? "Ver todos" : `Reavaliar limite (${toReview.size})`}</button>
          <button type="button" className="secondary-button compact-secondary" onClick={() => setEditingRule(true)}><SlidersHorizontal size={14} aria-hidden="true" />&nbsp;Regra do limite</button>
        </div>}
        {filter === "review" && <p className="muted">{toReview.size ? "Limite definido há mais de 90 dias." : "Nenhum limite com reavaliação vencida."}</p>}
        <ul>
          {list.map(({ customer, score }) => (
            <li key={customer.id}>
              <button type="button" aria-pressed={selectedId === customer.id} onClick={() => setSelectedId(customer.id)}>
                <span className={`score-dot is-${score.level}`} aria-label={`Score ${score.level}`} />
                <span className="credit-name"><strong>{customer.legal_name}</strong><small>{filter === "review" ? reviewLine(tables, customer.id) : score.lateTitles ? `${score.lateTitles} em atraso · ${score.maxLate} dias` : `Em aberto ${money(score.openAmount)}`}</small></span>
                <b>{score.score}</b>
              </button>
            </li>
          ))}
        </ul>
      </aside>
      {selectedId ? <Customer360 key={selectedId} customerId={selectedId} /> : <p className="muted">Escolha um cliente.</p>}
      {editingRule && <LimitPolicyDialog onClose={() => setEditingRule(false)} />}
    </div>
  );
}

/** "R$ 400,00 → R$ 1.050,00": o limite de hoje e o que a conta sugere. */
function reviewLine(tables: DemoTables, customerId: string) {
  const { credit } = customerPosition(tables, customerId);
  const { amount } = customerSuggestion(tables, customerId);
  return `R$ ${credit.limit} → ${amount === null ? "sem sugestão" : money(amount)}`;
}

function Customer360({ customerId }: { customerId: string }) {
  const tables = useDemoTables();
  const now = today();
  const { openCalculatorForCustomer } = useQuoteEditing();
  const navigate = useNavigate();
  const customer = tables.customers.find((item) => item.id === customerId)!;
  const score = customerScore(tables, customerId, now);
  const ie = customerIe(tables, customerId);
  const { credit, available } = customerPosition(tables, customerId);
  const concept = currentConcept(credit, score);
  const quotes = tables.quotes.filter((quote) => quote.customer_id === customerId).sort((a, b) => b.created_at.localeCompare(a.created_at));
  const approved = quotes.filter((quote) => quote.status === "approved");
  const items = tables.quote_items.filter((item) => approved.some((quote) => quote.id === item.quote_id));
  const byProduct = new Map<string, number>();
  for (const item of items) byProduct.set(item.product_name_snapshot, (byProduct.get(item.product_name_snapshot) ?? 0) + item.quantity);
  const avgDiscount = items.length ? items.reduce((sum, item) => sum + item.total_discount_percentage, 0) / items.length : 0;
  const ticket = approved.length ? approved.reduce((sum, quote) => sum + quote.product_subtotal, 0) / approved.length : 0;
  const { profile } = useAuth();
  const canSeeDocuments = can(profile, "customers.documents");
  const [docs, setDocs] = useState<CustomerDocument[]>(() => canSeeDocuments ? listCustomerDocuments(customerId) : []);
  const [docsError, setDocsError] = useState("");
  const [preview, setPreview] = useState<CustomerDocument | null>(null);
  useEffect(() => {
    if (!canSeeDocuments) return;
    let active = true;
    loadCustomerDocuments(customerId).then((files) => { if (active) setDocs(files); }, (error: Error) => { if (active) setDocsError(error.message); });
    return () => { active = false; };
  }, [customerId, canSeeDocuments]);
  const [agRisk, setAgRisk] = useState(false);
  const [message, setMessage] = useState("");
  const [notice, setNotice] = useState("");
  const thread = `cliente:${customerId}`;
  const chat = tables.erp.chat.filter((item) => item.thread === thread);

  async function addFiles(files: FileList | null) {
    if (!files?.length) return;
    setDocsError("");
    try {
      setDocs(await addCustomerDocuments(customerId, [...files]));
    } catch (error) {
      setDocsError(error instanceof Error ? error.message : "Não foi possível guardar os documentos.");
    }
  }

  return (
    <div className="credit-detail">
      <section className="credit-hero glass-dark">
        <Ring value={score.score} size={110} stroke={10} tone={levelTone[score.level]} />
        <div className="credit-hero-text">
          <p className="dash-greet">Score automático · atualizado pelos pagamentos</p>
          <h2>{customer.legal_name}</h2>
          <p>{customer.document ?? "Sem documento"} · {customer.phone ?? "sem telefone"}</p>
          <div className="credit-chips">
            <Chip tone={levelTone[score.level]}>{score.level === "vermelho" ? `Bloqueio: ${score.maxLate} dias de atraso` : score.level === "amarelo" ? "Atenção" : "Bom pagador"}</Chip>
            {concept && <Chip tone={concept === "Bom" ? "good" : "warn"}>Conceito: {concept}</Chip>}
            <Chip tone={ie?.status === "ativa" ? "good" : ie?.status === "não consultada" ? "muted" : "bad"}><ShieldCheck size={12} aria-hidden="true" /> IE {ie?.ie ?? "—"} · {ie?.status ?? "sem IE"}</Chip>
          </div>
        </div>
        <div className="credit-actions">
          <button type="button" className="primary-button compact-button" onClick={() => openCalculatorForCustomer({ id: customer.id, name: customer.legal_name, document: customer.document })}><FilePlus2 size={15} aria-hidden="true" />&nbsp;Nova venda</button>
          {/* Consulta simulada: só na demonstração, nunca sobre clientes reais. */}
          {!cleanWorkspaceEnabled && <button type="button" className="secondary-button compact-secondary" onClick={() => setAgRisk(true)}>Consultar AG Risk</button>}
          <button type="button" className="secondary-button compact-secondary" onClick={() => void requestApproval({ kind: "credito", title: `Revisar crédito: ${customer.legal_name}`, detail: `Score ${score.score}; em aberto ${money(score.openAmount)}.` }).then(() => setNotice("Pedido enviado para a gestão aprovar."))}>Pedir aprovação de crédito</button>
        </div>
      </section>
      {notice && <p className="erp-notice">{notice}</p>}

      <section className="kpi-strip">
        <div className="strip-card"><span className="strip-label">Ticket médio</span><strong className="strip-value">{money(ticket)}</strong><span className="strip-caption">{approved.length} pedidos aprovados</span></div>
        <div className="strip-card is-warn"><span className="strip-label">Em aberto</span><strong className="strip-value">{money(score.openAmount)}</strong></div>
        <div className={`strip-card${score.lateAmount ? " is-bad" : ""}`}><span className="strip-label">Em atraso</span><strong className="strip-value">{money(score.lateAmount)}</strong><span className="strip-caption">{score.lateTitles} títulos</span></div>
        <div className={`strip-card${available !== null && available < 0 ? " is-bad" : ""}`}><span className="strip-label">Limite disponível</span><strong className="strip-value">{available === null ? "—" : money(available)}</strong><span className="strip-caption">{available === null ? "sem limite definido" : `de R$ ${credit.limit}`}</span></div>
        <div className="strip-card"><span className="strip-label">Desconto médio concedido</span><strong className="strip-value">{avgDiscount.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%</strong></div>
      </section>

      {can(profile, "customers.creditLimit") && <LimitReview customerId={customerId} />}

      <div className="dash-columns">
        <section className="dash-card">
          <header className="dash-card-head"><h2>O que mais compra</h2></header>
          <BarList format="number" items={[...byProduct.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([label, value]) => ({ label, value, sub: "sacas" }))} />
        </section>
        <section className="dash-card">
          <header className="dash-card-head"><h2>Histórico de pedidos</h2></header>
          <ul className="erp-list">
            {quotes.slice(0, 8).map((quote) => (
              <li key={quote.id}><span className="erp-list-icon"><FileText size={15} aria-hidden="true" /></span><span><strong>#{quote.quote_number} · {quote.status === "approved" ? "Aprovado" : quote.status === "issued" ? "Enviado" : quote.status === "draft" ? "Rascunho" : "Cancelado"}</strong><small>{dateBr(quote.created_at)}</small></span><strong>{money(quote.grand_total)}</strong></li>
            ))}
            {quotes.length === 0 && <li className="muted">Sem pedidos.</li>}
          </ul>
        </section>
        {canSeeDocuments && <section className="dash-card">
          <header className="dash-card-head"><h2>Documentos do cliente</h2><span className="erp-chip is-muted"><Paperclip size={12} aria-hidden="true" /> {docs.length} anexos</span></header>
          <FileDropZone onFiles={(files) => void addFiles(files)} accept="image/*,application/pdf,audio/*" label="Arraste ficha, comprovantes, autorização assinada" hint="PDF, fotos, prints ou áudios do WhatsApp" />
          <p className="muted">{filesNotice}</p>
          {docsError && <p className="auth-error" role="alert">{docsError}</p>}
          {docs.length > 0 && <div className="file-thumbs">{docs.map((doc) => <FileThumb key={doc.id} file={doc} onClick={() => setPreview(doc)} />)}</div>}
        </section>}
        <section className="dash-card">
          <header className="dash-card-head"><h2><MessageCircle size={16} aria-hidden="true" /> Conversa interna sobre o cliente</h2><button type="button" className="secondary-button compact-secondary" onClick={() => { createThread({ kind: "cliente", customerId }); requestThread(thread); navigate("chat"); }}><Maximize2 size={14} aria-hidden="true" />&nbsp;Ampliar</button></header>
          <ul className="chat">
            {chat.length === 0 && <li className="muted">Nenhuma mensagem. Tudo que for combinado aqui fica registrado no cliente, sem depender do WhatsApp.</li>}
            {chat.map((item) => <li key={item.id}><strong>{item.author}</strong><span>{item.text}</span><small>{new Date(item.at).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</small></li>)}
          </ul>
          <form className="chat-form" onSubmit={(event) => { event.preventDefault(); void sendChat(thread, message); setMessage(""); }}>
            <input placeholder="Escreva para a equipe…" value={message} onChange={(event) => setMessage(event.target.value)} />
            <button type="submit" className="primary-button compact-button" aria-label="Enviar"><Send size={15} aria-hidden="true" /></button>
          </form>
        </section>
      </div>
      {preview && <CustomerFileDialog file={preview} onClose={() => setPreview(null)} />}
      {agRisk && (
        <Sheet variant="center" label="Consulta AG Risk" onClose={() => setAgRisk(false)}>
          <div className="kpi-sheet">
            <header className={`kpi-sheet-hero${score.level === "vermelho" ? " tone-red" : ""}`}><span className="kpi-sheet-icon"><ShieldCheck size={26} /></span><div><p>Consulta externa de crédito (AG Risk · simulada)</p><strong>{Math.max(120, score.score * 9)} pontos</strong><small>{customer.legal_name}</small></div></header>
            <dl className="doc-parties">
              <div><dt>Restrições</dt><dd>{score.level === "vermelho" ? "1 protesto em cartório" : "Nada consta"}</dd></div>
              <div><dt>Cônjuge</dt><dd>{score.level === "verde" ? "Nada consta" : "Consulta pendente"}</dd></div>
              <div><dt>Inscrição estadual</dt><dd>{ie?.status ?? "—"}</dd></div>
            </dl>
            <p className="muted">Com API aberta, o resultado entra direto na ficha e atualiza o score.</p>
          </div>
        </Sheet>
      )}
    </div>
  );
}
