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
  return <div className="muted" style={{ padding: "12px 24px" }}>Base local sem exemplos e sem histórico TGA. Nutrição/RLM preservados. <button type="button" className="secondary-button" onClick={download}>Baixar backup anterior à limpeza</button></div>;
}
