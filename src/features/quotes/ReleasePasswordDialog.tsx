import { useEffect, useState, type ReactNode } from "react";
import { Dialog } from "../../components/Dialog";
import { Select } from "../../components/Select";
import { listReleaseAdmins, type ReleaseAdmin } from "../../services/releasePasswordService";

type Props = {
  title: string;
  /** O que o administrador está liberando, uma frase por item. */
  reasons: readonly string[];
  /** Linha extra abaixo da lista (ex.: valor dos produtos). */
  summary?: ReactNode;
  submitLabel: string;
  onClose: () => void;
  /** Confere a senha e grava a liberação; um erro aparece na janela. */
  onSubmit: (adminId: string, password: string) => Promise<void>;
};

/**
 * Janela pequena em que um administrador digita a senha de liberação: para
 * desconto, preço abaixo da tabela ou venda bloqueada pelo crédito.
 */
export function ReleasePasswordDialog({ title, reasons, summary, submitLabel, onClose, onSubmit }: Props) {
  const [admins, setAdmins] = useState<ReleaseAdmin[] | null>(null);
  const [adminId, setAdminId] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    listReleaseAdmins()
      .then((list) => {
        if (!active) return;
        setAdmins(list);
        setAdminId(list.find((admin) => admin.hasPassword)?.id ?? "");
      })
      .catch(() => { if (active) { setAdmins([]); setError("Não foi possível carregar os administradores."); } });
    return () => { active = false; };
  }, []);

  const available = admins?.filter((admin) => admin.hasPassword) ?? [];
  const selected = available.find((admin) => admin.id === adminId);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy || !selected) return;
    if (!password) {
      setError("Digite a senha de liberação.");
      document.getElementById("releasePassword")?.focus();
      return;
    }
    setBusy(true);
    setError("");
    try {
      await onSubmit(selected.id, password);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Não foi possível liberar.");
      setPassword("");
      setBusy(false);
      document.getElementById("releasePassword")?.focus();
    }
  }

  return (
    <Dialog title={title} description="Esta venda precisa da senha de um administrador." size="small" onClose={() => { if (!busy) onClose(); }}>
      <form onSubmit={submit} noValidate>
        <ul className="release-reasons">
          {reasons.map((reason) => <li key={reason}>{reason}</li>)}
        </ul>
        {summary && <p className="release-total">{summary}</p>}
        {admins === null ? <p className="panel-loading">Carregando administradores…</p> : available.length === 0 ? (
          <p className="warning-message">Nenhum administrador cadastrou a senha de liberação. Um administrador cadastra a dele em Usuários.</p>
        ) : (
          <>
            {available.length > 1 && (
              <div className="field">
                <label htmlFor="releaseAdmin">Administrador</label>
                <Select id="releaseAdmin" value={adminId} onChange={(value) => { setAdminId(value); setError(""); }} options={available.map((admin) => ({ value: admin.id, label: admin.name }))} />
              </div>
            )}
            <div className="field">
              <label htmlFor="releasePassword">{available.length > 1 ? "Senha de liberação" : `Senha de liberação de ${selected?.name ?? "administrador"}`}</label>
              <input
                id="releasePassword"
                type="password"
                autoComplete="off"
                autoFocus
                maxLength={64}
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? "releaseError" : selected?.demoPassword ? "releaseDemoHint" : undefined}
                value={password}
                onChange={(event) => { setPassword(event.target.value); setError(""); }}
              />
              {selected?.demoPassword && <p className="field-hint" id="releaseDemoHint">Demonstração: a senha é {selected.demoPassword}. O administrador troca em Usuários.</p>}
            </div>
          </>
        )}
        {error && <p className="auth-error" id="releaseError" role="alert">{error}</p>}
        <div className="dialog-actions">
          <button type="button" className="secondary-button" disabled={busy} onClick={onClose}>Cancelar</button>
          {available.length > 0 && <button type="submit" className="primary-button" disabled={busy || !selected}>{busy ? "Conferindo…" : submitLabel}</button>}
        </div>
      </form>
    </Dialog>
  );
}
