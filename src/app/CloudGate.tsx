import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { setCloudViewer } from "../demo/app/session";
import { forgetParties } from "../demo/cloud/parties";
import { forgetRegistrations, refreshRegistrations, watchRegistrations } from "../demo/cloud/registrations";
import { findDeviceData, sendDeviceData, type UploadProgress, type UploadSummary } from "../demo/cloud/upload";
import { can } from "../domain/access/permissions";
import { AuthPage } from "../features/auth/AuthPage";
import { ChangePasswordPage } from "../features/auth/ChangePasswordPage";
import { PendingAccessPage } from "../features/auth/PendingAccessPage";
import { AuthLayout } from "../layouts/AuthLayout";
import type { UserProfile } from "../types/auth";
import { formatNumber } from "../utils/formatters";
import { useAuth } from "./AuthProvider";

/** Entrada do modo nuvem: login, envio do que este aparelho guardava e leitura do cadastro. */
export default function CloudGate({ children }: { children: ReactNode }) {
  const { session, profile, loading, signOut } = useAuth();
  if (loading) return <AuthLayout><p role="status">Abrindo…</p></AuthLayout>;
  if (!session) return <AuthPage />;
  if (!profile) {
    return <AuthLayout titleId="noProfileTitle">
      <h1 id="noProfileTitle">Não foi possível abrir seu acesso</h1>
      <p className="auth-lead">Confira a internet e tente de novo.</p>
      <button type="button" className="primary-button auth-submit" onClick={() => window.location.reload()}>Tentar de novo</button>
      <button type="button" className="text-button" onClick={() => void signOut()}>Sair</button>
    </AuthLayout>;
  }
  if (!profile.active) return <PendingAccessPage />;
  if (profile.mustChangePassword) return <ChangePasswordPage />;
  // Outro usuário, ou o mesmo com outro papel, recomeça com os dados que ele pode ver.
  return <Workspace key={`${profile.id}:${profile.role}`} profile={profile}>{children}</Workspace>;
}

type Stage = { name: "working"; progress: UploadProgress | null } | { name: "summary"; summary: UploadSummary } | { name: "ready" } | { name: "failed"; message: string };

function Workspace({ profile, children }: { profile: UserProfile; children: ReactNode }) {
  const { signOut } = useAuth();
  const [stage, setStage] = useState<Stage>({ name: "working", progress: null });
  const started = useRef(false);

  const open = useCallback(async () => {
    setStage({ name: "working", progress: null });
    setCloudViewer(profile);
    forgetRegistrations();
    forgetParties();
    try {
      if (!can(profile, "customers.view")) { setStage({ name: "ready" }); return; }
      const data = await findDeviceData();
      const summary = data && await sendDeviceData(data, (progress) => setStage({ name: "working", progress }));
      await refreshRegistrations();
      setStage(summary ? { name: "summary", summary } : { name: "ready" });
    } catch (error) {
      setStage({ name: "failed", message: error instanceof Error ? error.message : "Não foi possível abrir o cadastro." });
    }
  }, [profile]);

  // O modo estrito do React monta duas vezes; o envio começa uma vez só.
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void open();
  }, [open]);
  useEffect(() => stage.name === "ready" && can(profile, "customers.view") ? watchRegistrations() : undefined, [stage.name, profile]);

  if (stage.name === "ready") return children;
  if (stage.name === "summary") return <SummaryPage summary={stage.summary} onContinue={() => setStage({ name: "ready" })} />;
  if (stage.name === "failed") {
    return <AuthLayout titleId="cloudFailedTitle">
      <h1 id="cloudFailedTitle">Não foi possível continuar</h1>
      <p className="auth-error" role="alert">{stage.message}</p>
      <p className="auth-lead">Nada foi apagado deste aparelho. Tentar de novo continua de onde parou, sem repetir cadastros.</p>
      <button type="button" className="primary-button auth-submit" onClick={() => void open()}>Tentar de novo</button>
      <button type="button" className="text-button" onClick={() => void signOut()}>Sair</button>
    </AuthLayout>;
  }
  const { progress } = stage;
  return <AuthLayout titleId="cloudWorkingTitle">
    <h1 id="cloudWorkingTitle">{progress ? "Enviando os dados deste aparelho" : "Carregando o cadastro"}</h1>
    {progress && <p className="auth-lead">Isso acontece só uma vez em cada aparelho. Deixe esta página aberta até terminar.</p>}
    <p role="status">{progress ? `${progress.label}${progress.total ? `: ${formatNumber(progress.done)} de ${formatNumber(progress.total)}` : ""}` : "Aguarde um instante."}</p>
    {progress && progress.total > 0 && <progress className="cloud-progress" value={progress.done} max={progress.total} aria-label={progress.label} />}
  </AuthLayout>;
}

const count = (value: number, one: string, many: string) => `${formatNumber(value)} ${value === 1 ? one : many}`;

function SummaryPage({ summary, onContinue }: { summary: UploadSummary; onContinue: () => void }) {
  const lines = [
    summary.created > 0 && `${count(summary.created, "cliente novo no servidor", "clientes novos no servidor")}.`,
    summary.merged > 0 && `${count(summary.merged, "cliente já estava", "clientes já estavam")} no servidor e ${summary.merged === 1 ? "foi completado" : "foram completados"} com o que faltava.`,
    summary.keptAside > 0 && `${count(summary.keptAside, "cliente tinha dados diferentes", "clientes tinham dados diferentes")} nos dois lugares: ficou a alteração mais recente e a outra foi guardada para conferência.`,
    summary.suppliers > 0 && `${count(summary.suppliers, "fornecedor", "fornecedores")}.`,
    summary.files > 0 && `${count(summary.files, "foto ou documento", "fotos e documentos")}.`,
  ].filter(Boolean);
  return <AuthLayout titleId="cloudSummaryTitle">
    <h1 id="cloudSummaryTitle">Dados enviados</h1>
    <p className="auth-lead">O cadastro deste aparelho agora está no servidor e vale para todos.</p>
    {lines.length > 0 && <ul className="cloud-summary">{lines.map((line) => <li key={line as string}>{line}</li>)}</ul>}
    {summary.creditWaiting > 0 && <p className="auth-error" role="alert">Este aparelho também tem limites de crédito. Só um administrador pode enviá-los: peça para ele entrar uma vez neste aparelho.</p>}
    {summary.problems.length > 0 && <div role="alert">
      <p className="auth-error">{count(summary.problems.length, "item não foi enviado", "itens não foram enviados")}. {summary.problems.length === 1 ? "Ele continua" : "Eles continuam"} neste aparelho e na cópia guardada no servidor.</p>
      <ul className="cloud-summary">{summary.problems.map((problem, index) => <li key={index}><strong>{problem.name}</strong>: {problem.reason}</li>)}</ul>
    </div>}
    <button type="button" className="primary-button auth-submit" onClick={onContinue}>Abrir o sistema</button>
  </AuthLayout>;
}
