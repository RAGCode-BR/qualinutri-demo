import { cleanWorkspaceEnabled } from "../../demo/store/mode";
export function CleanupBackup() {
  if (!cleanWorkspaceEnabled) return null;
  function download() {
    const backup = localStorage.getItem("qualinutri-backup:before-cleanup");
    if (!backup) return;
    const url = URL.createObjectURL(new Blob([backup], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url; a.download = "qualinutri-backup-antes-da-limpeza.json"; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  const hasBackup = !!localStorage.getItem("qualinutri-backup:before-cleanup");
  return <div className="muted" style={{ padding: "12px 24px" }}>Base sem exemplos e sem histórico TGA. Dados de Nutrição/RLM já salvos neste navegador são preservados. {hasBackup && <button type="button" className="secondary-button" onClick={download}>Baixar backup anterior à limpeza</button>}</div>;
}
