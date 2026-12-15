/** Municípios do Brasil por UF, com o código do IBGE: { MT: [["5105101", "Juara"], …] }. Fonte: API de localidades do IBGE. */
export type Municipalities = Record<string, string[][]>;

let request: Promise<Municipalities> | null = null;

/** A lista é grande; só é baixada quando o cadastro abre. */
export function loadMunicipalities(): Promise<Municipalities> {
  request ??= import("./municipalities.json").then((module) => module.default as Municipalities);
  // Sem internet na primeira vez, a próxima abertura tenta de novo.
  request.catch(() => { request = null; });
  return request;
}

const normalize = (text: string) => text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z]/g, "");

/** Cadastros antigos têm só o nome da cidade, às vezes sem acento ou em maiúsculas. */
export function findMunicipality(list: Municipalities, state: string, city: string) {
  const name = normalize(city);
  const found = name ? list[state]?.find(([, item]) => normalize(item) === name) : undefined;
  return found ? { city_code: found[0], city: found[1] } : null;
}
