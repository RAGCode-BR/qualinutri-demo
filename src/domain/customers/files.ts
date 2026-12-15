/** Regras da aba "Imagens": os arquivos guardados na pasta do cliente. */

export type CustomerFileKind = "photo" | "signature" | "document" | "pdf";

const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];

export const FILE_KINDS: { id: CustomerFileKind; label: string; accept: string; empty: string; single: string }[] = [
  { id: "photo", label: "Fotografia", accept: IMAGE_TYPES.join(), empty: "Nenhuma foto do cliente.", single: "Foto do cliente" },
  { id: "signature", label: "Cartão de assinatura", accept: IMAGE_TYPES.join(), empty: "Nenhum cartão de assinatura.", single: "Cartão de assinatura" },
  { id: "document", label: "Documentos", accept: IMAGE_TYPES.join(), empty: "Nenhuma imagem de documento.", single: "Documento" },
  { id: "pdf", label: "PDF", accept: "application/pdf", empty: "Nenhum PDF.", single: "PDF" },
];

export const FILE_DESCRIPTION_MAX_LENGTH = 200;
/** 20 MB: cabe um PDF digitalizado com muitas páginas. As fotos são reduzidas ao guardar. */
export const FILE_MAX_BYTES = 20 * 1024 * 1024;
export const FILES_WARNING = "Os arquivos ficam só neste navegador, sem proteção por senha. Não anexe RG, imposto de renda ou assinatura reais antes do controle de acesso.";

export const isImage = (type: string) => type.startsWith("image/");

/** Lugar do arquivo na pasta. Anexos antigos, ou vindos da página de Crédito, não dizem o tipo. */
export function fileKind(file: { kind?: string; type: string }): CustomerFileKind {
  return FILE_KINDS.find((item) => item.id === file.kind)?.id ?? (file.type === "application/pdf" ? "pdf" : "document");
}

/** Motivo para recusar o arquivo em uma das quatro divisões; vazio quando está tudo certo. */
export function fileProblem(kind: CustomerFileKind, file: { name: string; type: string; size: number }): string {
  if (!file.size) return `${file.name} está vazio.`;
  if (file.size > FILE_MAX_BYTES) return `${file.name} passa de 20 MB. Reduza o arquivo e tente de novo.`;
  if (kind === "pdf") return file.type === "application/pdf" ? "" : `${file.name} não é um PDF. Imagens vão em Documentos.`;
  if (file.type === "application/pdf") return `${file.name} é um PDF. Use a divisão PDF.`;
  return IMAGE_TYPES.includes(file.type) ? "" : `${file.name} não é uma imagem aceita. Use JPG, PNG ou WebP.`;
}

/** A foto mais nova é a que aparece na ficha. A lista vem da mais antiga para a mais nova. */
export function currentPhoto<T extends { kind?: string; type: string }>(files: readonly T[]): T | undefined {
  return files.filter((file) => fileKind(file) === "photo" && isImage(file.type)).at(-1);
}

/** Arquivo como a aba o mostra: já guardado, ou recém-escolhido (com `file`) e à espera do salvar. */
export type FileDraft = { id: string; name: string; type: string; kind: CustomerFileKind; description: string; addedAt?: string; addedBy?: string; file?: File };

/** O que a aba mudou em relação ao que estava guardado ao abrir o cadastro. */
export function fileChanges(saved: readonly FileDraft[], drafts: readonly FileDraft[]) {
  return {
    added: drafts.flatMap(({ file, kind, description }) => file ? [{ file, kind, description }] : []),
    described: Object.fromEntries(drafts.filter((draft) => saved.some((item) => item.id === draft.id && item.description !== draft.description)).map((draft) => [draft.id, draft.description])),
    removed: saved.filter((item) => !drafts.some((draft) => draft.id === item.id)).map((item) => item.id),
  };
}

export const hasFileChanges = ({ added, described, removed }: ReturnType<typeof fileChanges>) => Boolean(added.length || removed.length || Object.keys(described).length);
