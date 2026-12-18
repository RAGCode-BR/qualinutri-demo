import { useEffect, useMemo, useState } from "react";
import { Panel } from "../../components/Panel";
import { Dialog } from "../../components/Dialog";
import { ScrollableTable } from "../../components/ScrollableTable";
import { Notice, type NoticeState } from "../../components/Notice";
import { filterParties, isCustomer, isSupplier, kindLabels, parseTga, type TgaParty, type TgaPreview } from "../../demo/registrations/tga";
import { importParties, listImports, listParties, originalImport } from "../../demo/registrations/storage";
import { validateDocument } from "../../domain/documents/brazilianDocument";
import { useNavigate } from "../../app/NavigationContext";
import { cloudWorkspaceEnabled } from "../../demo/store/mode";
import { partyRaw } from "../../demo/cloud/parties";
import { CleanupBackup } from "../../components/demo/CleanupBackup";

function download(file: Blob, name: string) {
  const url = URL.createObjectURL(file), a = document.createElement("a");
  a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function RegistrationsPage() {
  const navigate = useNavigate();
  const [rows, setRows] = useState<TgaParty[]>([]), [history, setHistory] = useState<Awaited<ReturnType<typeof listImports>>>([]);
  const [kind, setKind] = useState<"all" | "customers" | "suppliers" | "both">("suppliers");
  const [search, setSearch] = useState(""), [page, setPage] = useState(0);
  const [detail, setDetail] = useState<TgaParty | null>(null), [notice, setNotice] = useState<NoticeState>(null);
  const [loading, setLoading] = useState(true), [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<{ file: File; hash: string; preview: TgaPreview } | null>(null);
  // No modo nuvem, a linha original vem só ao abrir a ficha.
  const [raw, setRaw] = useState("");
  useEffect(() => {
    if (!cloudWorkspaceEnabled || !detail) return;
    let active = true;
    setRaw("Carregando…");
    partyRaw(detail.id).then((text) => { if (active) setRaw(text); }, () => { if (active) setRaw("Não foi possível carregar o registro original."); });
    return () => { active = false; };
  }, [detail]);
  async function refresh() {
    const [parties, imports] = await Promise.all([listParties(), listImports()]);
    setRows(parties.sort((a, b) => a.name.localeCompare(b.name, "pt-BR"))); setHistory(imports);
  }
  useEffect(() => { void refresh().catch(error => setNotice({ kind: "error", text: String(error.message) })).finally(() => setLoading(false)); }, []);
  const filtered = useMemo(() => filterParties(rows, kind, search), [rows, kind, search]);
  const currentPage = Math.min(page, Math.max(0, Math.ceil(filtered.length / 30) - 1));
  const known = new Set(rows.map(row => row.id));
  const skipped = pending?.preview.parties.filter(row => known.has(row.id)).length ?? 0;
  async function inspect(file?: File) {
    if (!file) return;
    setBusy(true); setPending(null); setNotice(null);
    try {
      if (file.size > 30_000_000) throw new Error("Selecione um backup de cadastros de até 30 MB.");
      const bytes = await file.arrayBuffer();
      const preview = parseTga(new TextDecoder("windows-1252").decode(bytes), file.name);
      const digest = await crypto.subtle.digest("SHA-256", bytes);
      setPending({ file, preview, hash: Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("") });
    } catch (error) { setNotice({ kind: "error", text: (error as Error).message }); }
    finally { setBusy(false); }
  }
  async function apply() {
    if (!pending || busy) return;
    setBusy(true);
    try {
      const result = await importParties(pending.preview, pending.file, pending.hash);
      await refresh(); setPending(null);
      setNotice({ kind: "success", text: `Backup carregado: ${result.added} cadastros adicionados; ${result.skipped} códigos já existentes preservados.` });
    } catch (error) { setNotice({ kind: "error", text: (error as Error).message }); }
    finally { setBusy(false); }
  }
  return <>
    <Notice notice={notice} />
    <Panel title="Clientes e fornecedores" description="Consulte os contatos, documentos e endereços. Quem é cliente e fornecedor aparece nas duas consultas.">
      <p>{rows.length.toLocaleString("pt-BR")} cadastros únicos · {rows.filter(isCustomer).length.toLocaleString("pt-BR")} clientes · {rows.filter(isSupplier).length.toLocaleString("pt-BR")} fornecedores · {rows.filter(row => row.kind === "A").length} em ambos</p>
      <div className="form-grid">
        <label className="field">Consultar<select value={kind} onChange={e => { setKind(e.target.value as typeof kind); setPage(0); }}><option value="suppliers">Fornecedores</option><option value="customers">Clientes</option><option value="both">Clientes e fornecedores ao mesmo tempo</option><option value="all">Todos os cadastros</option></select></label>
        <label className="field">Buscar nome, código, CPF/CNPJ, telefone ou cidade<input type="search" value={search} onChange={e => { setSearch(e.target.value); setPage(0); }} /></label>
      </div>
      <button className="secondary-button" onClick={() => navigate("customers")}>Gerenciar clientes</button>
      {loading ? <p>Carregando cadastros…</p> : !filtered.length ? <p>Nenhum cadastro encontrado. Ajuste a busca ou carregue um arquivo em Backups de cadastros.</p> : <>
        <ScrollableTable><table className="data-table"><thead><tr><th>Código</th><th>Nome / razão social</th><th>Tipo</th><th>CPF/CNPJ</th><th>Cidade / UF</th><th>Telefone</th><th>Ficha</th></tr></thead><tbody>
          {filtered.slice(currentPage * 30, (currentPage + 1) * 30).map(p => <tr key={p.id}><td>{p.code}</td><td>{p.name}</td><td>{kindLabels[p.kind]}</td><td>{p.document || "—"}</td><td>{[p.city, p.state].filter(Boolean).join(" / ")}</td><td>{p.phone || "—"}</td><td><button className="row-button" onClick={() => setDetail(p)}>Ver cadastro<span className="sr-only"> {p.code}</span></button></td></tr>)}
        </tbody></table></ScrollableTable>
        <div className="customer-pagination"><span>{filtered.length.toLocaleString("pt-BR")} encontrados · página {currentPage + 1} de {Math.ceil(filtered.length / 30)}</span><button className="secondary-button" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>Anterior</button><button className="secondary-button" disabled={(currentPage + 1) * 30 >= filtered.length} onClick={() => setPage(currentPage + 1)}>Próxima</button></div>
      </>}
    </Panel>
    <details className="panel"><summary>Backups de cadastros</summary>
    <Panel title="Carregar backup de clientes e fornecedores">
      <label className="field">Arquivo de cadastros (.txt, formato CFO)<input type="file" accept=".txt" disabled={busy} onChange={e => { void inspect(e.target.files?.[0]); e.target.value = ""; }} /></label>
      <p>Confira a prévia antes de importar. Códigos existentes não serão substituídos. Documentos iguais em códigos diferentes são sinalizados, sem unir pessoas automaticamente.</p>
      <p className="field-hint">{cloudWorkspaceEnabled ? "A importação vale para todos os aparelhos." : "A importação fica neste navegador."} O arquivo original, incluindo observações e campos ainda não mapeados, é guardado integralmente. Não cria contas a pagar, saldo, crédito ou movimentos financeiros.</p>
      {busy && <p role="status">Processando…</p>}
      {pending && <section>
        <h3>Prévia · {pending.file.name}</h3>
        <p>{pending.preview.parties.length} cadastros únicos: {pending.preview.customers} somente clientes, {pending.preview.suppliers} somente fornecedores e {pending.preview.both} ambos.</p>
        <p>{pending.preview.parties.length - skipped} novos · {skipped} códigos já existentes · {pending.preview.repeatedDocuments} repetições de documento · {pending.preview.missingDocuments} sem documento.</p>
        <p>{pending.preview.auxiliary} registros auxiliares preservados no original. Situação ativa/inativa, restrições de crédito e valores históricos não foram interpretados.</p>
        <ScrollableTable><table className="data-table"><thead><tr><th>Código</th><th>Nome</th><th>Tipo</th><th>Cidade</th></tr></thead><tbody>{pending.preview.parties.slice(0, 5).map(p => <tr key={p.id}><td>{p.code}</td><td>{p.name}</td><td>{kindLabels[p.kind]}</td><td>{p.city}</td></tr>)}</tbody></table></ScrollableTable>
        <button className="primary-button" disabled={busy} onClick={() => void apply()}>Confirmar importação</button><button className="secondary-button" disabled={busy} onClick={() => setPending(null)}>Cancelar prévia</button>
      </section>}
      {history.length > 0 && <><h3>Arquivos guardados</h3>{history.map(entry => <p key={entry.id}>{entry.fileName} · {entry.count} cadastros · {new Date(entry.importedAt).toLocaleString("pt-BR")} <button className="secondary-button" onClick={() => void originalImport(entry.id).then(original => download(original.file, original.fileName)).catch(error => setNotice({ kind: "error", text: error.message }))}>Baixar arquivo original</button></p>)}</>}
      {!cloudWorkspaceEnabled && <CleanupBackup />}
    </Panel>
    </details>
    {detail && <Dialog title={detail.name} description={`${detail.code} · ${kindLabels[detail.kind]}`} onClose={() => setDetail(null)}>
      <dl className="customer-facts">{Object.entries({ "Nome fantasia": detail.tradeName, "CPF/CNPJ": detail.document, "IE/RG": detail.registration, Endereço: detail.street, Bairro: detail.district, Cidade: detail.city, UF: detail.state, CEP: detail.postalCode, Telefone: detail.phone, "Telefone 2": detail.phoneSecondary, "E-mail": detail.email, "Arquivo de origem": detail.sourceFile }).map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{value || "Não informado"}</dd></div>)}</dl>
      {detail.document && !validateDocument(detail.document).valid && <p className="warning-message">CPF/CNPJ inválido ou incompleto no arquivo original. O texto foi preservado para conferência.</p>}
      <p>Situação cadastral e crédito não conferidos.</p>
      <details><summary>Registro original do cadastro</summary><pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{detail.raw || raw}</pre></details>
    </Dialog>}
  </>;
}
