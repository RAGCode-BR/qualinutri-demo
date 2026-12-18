import { Camera, FolderOpen, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import { FileDropZone } from "../../../components/demo/FileDropZone";
import { filesNotice } from "../../../demo/services/customerDocumentService";
import { newId } from "../../../demo/store/ids";
import { FILE_DESCRIPTION_MAX_LENGTH, FILE_KINDS, fileProblem, isImage, type CustomerFileKind, type FileDraft } from "../../../domain/customers/files";
import { FilePreview, FileThumb } from "../CustomerFiles";
import { FormField } from "./FormField";
import { WebcamCapture } from "./WebcamCapture";

type Props = {
  value: FileDraft[];
  onChange: (update: (current: FileDraft[]) => FileDraft[]) => void;
  /** Como a pasta estava ao abrir o cadastro. */
  saved: readonly FileDraft[];
  page: CustomerFileKind;
  onPage: (page: CustomerFileKind) => void;
  canDelete: boolean;
};

/** Alguns arquivos têm nome de imagem e não abrem; melhor avisar antes de guardar. */
async function opens(file: File) {
  if (!isImage(file.type)) return true;
  try {
    (await createImageBitmap(file)).close();
    return true;
  } catch {
    return false;
  }
}

export function ImagesTab({ value, onChange, saved, page, onPage, canDelete }: Props) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [webcam, setWebcam] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const input = useRef<HTMLInputElement>(null);

  const kind = FILE_KINDS.find((item) => item.id === page)!;
  // Os mais novos primeiro: em Fotografia, o primeiro é o que aparece na ficha.
  const files = value.filter((file) => file.kind === page).reverse();
  const selected = files.find((file) => file.id === selectedId) ?? files[0];
  const removed = saved.filter((file) => file.kind === page && !value.some((item) => item.id === file.id));

  function open(next: CustomerFileKind) {
    onPage(next);
    setWebcam(false);
    setErrors([]);
  }

  /** Devolve os excluídos ao lugar de antes; os recém-escolhidos continuam por último. */
  function restore() {
    const position = (file: FileDraft) => saved.some((item) => item.id === file.id) ? saved.findIndex((item) => item.id === file.id) : saved.length;
    onChange((current) => [...current, ...removed].sort((a, b) => position(a) - position(b)));
  }

  async function add(chosen: File[]) {
    const found: string[] = [];
    const accepted: FileDraft[] = [];
    for (const file of chosen) {
      const problem = fileProblem(page, file) || (await opens(file) ? "" : `${file.name} não abriu como imagem. Use JPG ou PNG.`);
      if (problem) found.push(problem);
      else accepted.push({ id: newId(), name: file.name, type: file.type, kind: page, description: "", file });
    }
    setErrors(found);
    if (!accepted.length) return;
    onChange((current) => [...current, ...accepted]);
    setSelectedId(accepted.at(-1)!.id);
    setWebcam(false);
  }

  return <>
    <div className="form-subtabs" role="group" aria-label="Tipo de arquivo">
      {FILE_KINDS.map((item) => {
        const count = value.filter((file) => file.kind === item.id).length;
        return <button key={item.id} type="button" aria-pressed={page === item.id} onClick={() => open(item.id)}>{item.label}{count > 0 && ` (${count})`}</button>;
      })}
    </div>

    <div className="file-sources">
      <button type="button" className="secondary-button compact-secondary" onClick={() => input.current?.click()}><FolderOpen size={15} aria-hidden="true" />&nbsp;Arquivo</button>
      {page !== "pdf" && <button type="button" className="secondary-button compact-secondary" aria-pressed={webcam} onClick={() => { setErrors([]); setWebcam(!webcam); }}><Camera size={15} aria-hidden="true" />&nbsp;Webcam</button>}
      <span className="field-hint">Scanner: digitalize pelo programa do aparelho e escolha o arquivo aqui.</span>
      <input ref={input} type="file" multiple hidden accept={kind.accept} aria-label={`Escolher arquivo: ${kind.label}`} onChange={(event) => { void add([...event.target.files ?? []]); event.target.value = ""; }} />
    </div>
    {errors.map((message) => <p key={message} className="auth-error" role="alert">{message}</p>)}

    {webcam ? <WebcamCapture onShot={(file) => void add([file])} onClose={() => setWebcam(false)} />
      : selected ? <>
        <FilePreview key={selected.id} file={selected} actions={(canDelete || selected.file) && <button type="button" className="row-button is-danger" onClick={() => onChange((current) => current.filter((file) => file.id !== selected.id))}><Trash2 size={14} aria-hidden="true" />&nbsp;Excluir</button>} />
        <FormField id="customer-file-description" label="Descrição">
          {(props) => <input {...props} maxLength={FILE_DESCRIPTION_MAX_LENGTH} autoComplete="off" value={selected.description}
            onChange={(event) => { const description = event.target.value; onChange((current) => current.map((file) => file.id === selected.id ? { ...file, description } : file)); }} />}
        </FormField>
      </> : <FileDropZone accept={kind.accept} label={kind.empty} hint="Arraste para cá ou clique para escolher" onFiles={(chosen) => void add([...chosen])} />}

    {!webcam && files.length > 1 && <div className="file-thumbs">{files.map((file) => <FileThumb key={file.id} file={file} pressed={file.id === selected?.id} onClick={() => setSelectedId(file.id)} />)}</div>}
    {removed.length > 0 && <p className="file-removed" role="status">
      {removed.length === 1 ? "1 arquivo será excluído" : `${removed.length} arquivos serão excluídos`} quando você salvar o cadastro.{" "}
      <button type="button" className="link-button" onClick={restore}>Desfazer</button>
    </p>}
    <p className="muted file-warning">{filesNotice}</p>
  </>;
}
