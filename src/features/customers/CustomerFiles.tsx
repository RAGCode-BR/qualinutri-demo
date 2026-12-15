import { FileText, Music, Printer } from "lucide-react";
import { useEffect, useState } from "react";
import { Dialog } from "../../components/Dialog";
import { loadEvidence } from "../../demo/checklist/evidence";
import { listCustomerDocuments } from "../../demo/services/customerDocumentService";
import { currentPhoto, FILE_KINDS, isImage, type FileDraft } from "../../domain/customers/files";

const kindOf = (file: FileDraft) => FILE_KINDS.find((item) => item.id === file.kind)!;
const formatDay = (value: string) => new Date(value).toLocaleDateString("pt-BR");
export const fileTitle = (file: FileDraft) => file.description.trim() || kindOf(file).single;

/** Endereço temporário do arquivo: `undefined` enquanto carrega, `null` quando não está neste navegador. */
function useFileUrl({ id, file }: FileDraft) {
  const [url, setUrl] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let active = true;
    let created: string | null = null;
    setUrl(undefined);
    void (file ? Promise.resolve<Blob | null>(file) : loadEvidence(id)).then((blob) => {
      if (!active) return;
      created = blob && URL.createObjectURL(blob);
      setUrl(created);
    });
    return () => { active = false; if (created) URL.revokeObjectURL(created); };
  }, [id, file]);
  return url;
}

/** Imprime só o arquivo, em uma página própria. */
function printFile(url: string, file: FileDraft) {
  const frame = document.createElement("iframe");
  frame.className = "print-frame";
  frame.title = "Impressão";
  const print = () => {
    const target = frame.contentWindow;
    if (!target) return;
    target.addEventListener("afterprint", () => frame.remove(), { once: true });
    target.focus();
    target.print();
  };
  if (isImage(file.type)) {
    document.body.append(frame);
    const page = frame.contentDocument!;
    page.title = fileTitle(file);
    const image = page.createElement("img");
    image.alt = "";
    image.style.cssText = "display:block;max-width:100%;max-height:95vh;margin:auto";
    image.onload = print;
    image.src = url;
    page.body.append(image);
  } else {
    frame.onload = print;
    frame.src = url;
    document.body.append(frame);
  }
}

/** Arquivo em tamanho grande e o botão de imprimir. */
export function FilePreview({ file, actions }: { file: FileDraft; actions?: React.ReactNode }) {
  const url = useFileUrl(file);
  const printable = isImage(file.type) || file.type === "application/pdf";
  return <div className="file-preview">
    <div className="file-stage">
      {url === undefined ? <p className="muted">Carregando…</p>
        : url === null ? <p className="muted">Este arquivo não está neste navegador.</p>
          : isImage(file.type) ? <img src={url} alt={fileTitle(file)} />
            : file.type === "application/pdf" ? <iframe title={fileTitle(file)} src={url} />
              : file.type.startsWith("audio/") ? <audio controls src={url} aria-label={fileTitle(file)} />
                : <a href={url} download={file.name}>Baixar {file.name}</a>}
    </div>
    <div className="file-preview-foot">
      <span className="cell-sub">{file.name}{file.file ? " · será guardado ao salvar o cadastro" : file.addedAt ? ` · ${formatDay(file.addedAt)}${file.addedBy ? `, por ${file.addedBy}` : ""}` : ""}</span>
      <span className="file-preview-actions">
        {url && printable && <button type="button" className="row-button" onClick={() => printFile(url, file)}><Printer size={14} aria-hidden="true" />&nbsp;Imprimir</button>}
        {actions}
      </span>
    </div>
  </div>;
}

export function FileThumb({ file, pressed, onClick }: { file: FileDraft; pressed?: boolean; onClick: () => void }) {
  const url = useFileUrl(file);
  return <button type="button" className="file-thumb" aria-pressed={pressed} title={file.name} onClick={onClick}>
    <span className="file-thumb-image">{url && isImage(file.type) ? <img src={url} alt="" /> : file.type.startsWith("audio/") ? <Music size={24} aria-hidden="true" /> : <FileText size={24} aria-hidden="true" />}</span>
    <span className="file-thumb-name">{fileTitle(file)}</span>
  </button>;
}

export function CustomerFileDialog({ file, onClose }: { file: FileDraft; onClose: () => void }) {
  return <Dialog size="large" dismissible title={fileTitle(file)} onClose={onClose}>
    <FilePreview file={file} />
    <div className="dialog-actions"><button type="button" className="secondary-button" onClick={onClose}>Fechar</button></div>
  </Dialog>;
}

/** Pasta do cliente na ficha: a foto atual e os demais arquivos. Só para quem pode ver documentos. */
export function CustomerFilesDetails({ customerId }: { customerId: string }) {
  const [files] = useState<FileDraft[]>(() => listCustomerDocuments(customerId));
  const [open, setOpen] = useState<FileDraft | null>(null);
  if (!files.length) return null;
  const photo = currentPhoto(files);
  const ordered = FILE_KINDS.flatMap((kind) => files.filter((file) => file.kind === kind.id).reverse());
  return <section className="detail-section" aria-labelledby="detailFiles">
    <h3 id="detailFiles">Imagens e documentos</h3>
    <div className="file-thumbs">{(photo ? [photo, ...ordered.filter((file) => file !== photo)] : ordered).map((file) => <FileThumb key={file.id} file={file} onClick={() => setOpen(file)} />)}</div>
    {open && <CustomerFileDialog file={open} onClose={() => setOpen(null)} />}
  </section>;
}
