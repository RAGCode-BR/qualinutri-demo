import { useState } from "react";
import { ExternalLink } from "lucide-react";
import { useAuth } from "../../app/AuthProvider";
import { Dialog } from "../../components/Dialog";
import { useDemoTables } from "../../demo/app/useDemoTables";
import { ieRecord } from "../../demo/erp/ie";
import { can } from "../../domain/access/permissions";
import { IE_SITUATIONS, SINTEGRA_URL, type IeSituation } from "../../domain/customers/stateRegistration";
import { saveIeSituation } from "../../services/stateRegistrationService";

type Props = { customerId: string; ie: string };

/** Situação de uma inscrição estadual, com quem conferiu, e o botão para informar a atual. */
export function IeSituationLine({ customerId, ie }: Props) {
  const { profile } = useAuth();
  const tables = useDemoTables();
  const [asking, setAsking] = useState(false);
  const record = ieRecord(tables, customerId, ie);
  return <div className="ie-situation">
    <p>IE <strong>{ie}</strong> · <strong className={record ? record.status === "ativa" ? "is-good" : "is-bad" : "is-bad"}>{record?.status ?? "não conferida"}</strong>
      {record && <span className="cell-sub">Conferida em {new Date(record.checkedAt).toLocaleDateString("pt-BR")}{record.checkedBy && ` por ${record.checkedBy}`}</span>}</p>
    {can(profile, "customers.edit") && <button type="button" className="secondary-button compact-secondary" onClick={() => setAsking(true)}>{record ? "Atualizar situação" : "Informar situação"}</button>}
    {asking && <IeSituationDialog customerId={customerId} ie={ie} onClose={() => setAsking(false)} />}
  </div>;
}

/** A pessoa consulta o SINTEGRA e informa o que apareceu; ainda não há consulta automática. */
export function IeSituationDialog({ customerId, ie, onClose }: Props & { onClose: () => void }) {
  const [status, setStatus] = useState<IeSituation | "">("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    event.stopPropagation();
    if (busy) return;
    if (!status) return setError("Escolha a situação que apareceu na consulta.");
    setBusy(true);
    setError("");
    try {
      await saveIeSituation(customerId, ie, status);
      onClose();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Não foi possível gravar a situação.");
      setBusy(false);
    }
  }

  return <Dialog title="Situação da inscrição estadual" description={`IE ${ie}`} size="small" onClose={() => { if (!busy) onClose(); }}>
    <form onSubmit={submit} noValidate>
      <p>Consulte a inscrição e marque a situação que aparecer. Fica gravado quem conferiu e quando.</p>
      <p><a className="field-link" href={SINTEGRA_URL} target="_blank" rel="noreferrer"><ExternalLink size={13} aria-hidden="true" /> Abrir o SINTEGRA</a></p>
      <fieldset className="ie-options">
        <legend>Situação</legend>
        {IE_SITUATIONS.map((option) => <label key={option.value}>
          <input type="radio" name="ieSituation" value={option.value} checked={status === option.value} onChange={() => { setStatus(option.value); setError(""); }} /> {option.label}
        </label>)}
      </fieldset>
      {error && <p className="auth-error" role="alert">{error}</p>}
      <div className="dialog-actions">
        <button type="button" className="secondary-button" disabled={busy} onClick={onClose}>Cancelar</button>
        <button type="submit" className="primary-button" disabled={busy}>{busy ? "Salvando…" : "Salvar situação"}</button>
      </div>
    </form>
  </Dialog>;
}
