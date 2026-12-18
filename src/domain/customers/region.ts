/** Região de entrega do cadastro do cliente: texto livre, usado para montar cargas e nos relatórios. */
export const NO_REGION = "Sem região";

/** Região limpa (sem espaços sobrando); null quando o cliente não tem região. */
export function regionOf(value: string | null | undefined): string | null {
  const text = value?.replace(/\s+/g, " ").trim();
  return text ? text : null;
}

export const regionLabel = (value: string | null | undefined) => regionOf(value) ?? NO_REGION;

/** Regiões distintas, na ordem em que aparecem, sem repetir. */
export function distinctRegions(values: Array<string | null | undefined>): string[] {
  return [...new Set(values.map(regionLabel))];
}
