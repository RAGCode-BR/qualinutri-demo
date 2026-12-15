import { exportBackup, restoreBackup } from "./backup";
import "./page.css";

const download = document.querySelector<HTMLButtonElement>("#export")!;
const restoreForm = document.querySelector<HTMLFormElement>("#restore")!;
const file = document.querySelector<HTMLInputElement>("#file")!;
const status = document.querySelector<HTMLParagraphElement>("#status")!;
const https = location.protocol === "https:";

restoreForm.hidden = !https;
document.querySelector<HTMLElement>("#https-note")!.hidden = https;

function describeCounts(counts: Awaited<ReturnType<typeof exportBackup>>["summary"]) {
  const archived = counts.archivedProducts
    ? ` A cópia anterior à limpeza tem ${counts.archivedProducts} produtos arquivados, separados do catálogo atual.`
    : "";
  return `Clientes importados: ${counts.importedCustomers}. Clientes cadastrados na área de trabalho: ${counts.localCustomers}. Fornecedores importados: ${counts.suppliers}. Produtos no catálogo: ${counts.products}.${archived}`;
}

async function run(message: string, operation: () => Promise<string>) {
  download.disabled = true;
  restoreForm.inert = true;
  status.textContent = message;
  try {
    status.textContent = await operation();
  } catch (error) {
    status.textContent = error instanceof Error ? error.message : "Não foi possível concluir a transferência.";
  } finally {
    download.disabled = false;
    restoreForm.inert = false;
  }
}

download.addEventListener("click", () => {
  void run("Preparando cópia…", async () => {
    const backup = await exportBackup();
    const url = URL.createObjectURL(backup.file);
    const link = document.createElement("a");
    link.href = url;
    link.download = "qualinutri-transferencia.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
    return `Cópia preparada. Confira o download. ${describeCounts(backup.summary)}`;
  });
});

restoreForm.addEventListener("submit", event => {
  event.preventDefault();
  const backup = file.files?.[0];
  if (!https || !backup) return;
  void run("Recuperando dados…", async () => {
    const result = await restoreBackup(backup);
    file.value = "";
    return `Recuperação concluída. ${describeCounts(result)} Arquivos originais: ${result.imports}. Evidências: ${result.evidence}. Volte à demo para conferir seus dados.`;
  });
});
