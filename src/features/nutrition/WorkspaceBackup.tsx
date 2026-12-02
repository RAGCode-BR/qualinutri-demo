import { useRef } from "react";
import { db } from "../../demo/store/db";
import { nutritionState } from "../../demo/nutrition/service";
import { downloadText } from "../../demo/nutrition/exports";
import { mergeWorkspace, readWorkspaceBackup, workspaceBackup } from "../../demo/nutrition/workspaceBackup";
import { getDemoViewer } from "../../demo/app/session";

export function WorkspaceBackup({ onNotice }: { onNotice: (message: string, error?: boolean) => void }) {
  const input = useRef<HTMLInputElement>(null);
  async function restore(file?: File) {
    if (!file) return;
    try {
      if (getDemoViewer().role === "consulta") throw new Error("O perfil Consulta só visualiza.");
      if (file.size > 6_000_000) throw new Error("Selecione um backup de até 6 MB.");
      const recovered = readWorkspaceBackup(await file.text());
      const before = nutritionState();
      const merged = mergeWorkspace(before, recovered);
      db.write(tables => { tables.nutrition = merged; });
      onNotice(`Recuperação salva: ${merged.diets.length - before.diets.length} formulações e ${merged.feeds.length - before.feeds.length} alimentos adicionados. Os cadastros atuais foram mantidos.`);
    } catch (error) {
      onNotice(error instanceof Error ? error.message : "Não foi possível restaurar o backup.", true);
    } finally { if (input.current) input.current.value = ""; }
  }
  return <section>
    <h3>Backup de Nutrição e formulação</h3>
    <p>Transfira fórmulas, alimentos, nutrientes e arquivos de origem entre o computador e o sistema online. A recuperação acrescenta os dados sem substituir cadastros com o mesmo identificador.</p>
    <div className="nutrition-actions">
      <button type="button" className="secondary-button" onClick={() => downloadText("qualinutri-nutricao-backup.json", JSON.stringify(workspaceBackup(nutritionState())), "application/json")}>Baixar backup de nutrição</button>
      <button type="button" className="secondary-button" onClick={() => input.current?.click()}>Recuperar backup de nutrição</button>
      <input ref={input} type="file" accept=".json" hidden onChange={event => void restore(event.target.files?.[0])} />
    </div>
  </section>;
}
