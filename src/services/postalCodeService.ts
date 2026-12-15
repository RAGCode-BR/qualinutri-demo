export type PostalCodeAddress = { street: string; district: string; city: string; state: string; city_code: string };

/**
 * Endereço do CEP no ViaCEP, serviço público e gratuito. Só o número do CEP sai do sistema.
 * Cidades de CEP único, como Juara, voltam sem rua e bairro. Devolve null se o CEP não existe.
 */
export async function lookupPostalCode(postalCode: string): Promise<PostalCodeAddress | null> {
  const digits = postalCode.replace(/\D/g, "");
  const response = await fetch(`https://viacep.com.br/ws/${digits}/json/`, { signal: AbortSignal.timeout(8000), referrerPolicy: "no-referrer" });
  if (!response.ok) throw new Error("Não foi possível buscar o CEP.");
  const data = await response.json() as Partial<Record<"logradouro" | "bairro" | "localidade" | "uf" | "ibge" | "erro", string>>;
  if (data.erro || !data.localidade || !data.uf) return null;
  return { street: data.logradouro ?? "", district: data.bairro ?? "", city: data.localidade, state: data.uf, city_code: data.ibge ?? "" };
}
