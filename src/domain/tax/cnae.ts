/** Atividades econômicas (subclasses da CNAE): [["0151201", "CRIAÇÃO DE BOVINOS PARA CORTE"], …]. Fonte: API de CNAE do IBGE. */
export type CnaeList = string[][];

let request: Promise<CnaeList> | null = null;

/** A lista é grande; só é baixada quando o cadastro abre. */
export function loadCnae(): Promise<CnaeList> {
  request ??= import("./cnae.json").then((module) => module.default as CnaeList);
  // Sem internet na primeira vez, a próxima abertura tenta de novo.
  request.catch(() => { request = null; });
  return request;
}

/** "0151201" → "0151-2/01". */
export const formatCnae = (code: string) => code.replace(/^(\d{4})(\d)(\d{2})$/, "$1-$2/$3");
