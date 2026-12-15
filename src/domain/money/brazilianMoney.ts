const formatter = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** 3000 → "3.000,00". */
export function formatMoneyInput(value: number) {
  return formatter.format(value);
}

/** "3000", "3.000", "3.000,50" ou "R$ 3.000,50" → número. Devolve null quando não é um valor em reais. */
export function parseMoney(value: string): number | null {
  const text = value.replace(/R\$/i, "").replace(/\s/g, "");
  if (!/^(\d+|\d{1,3}(\.\d{3})+)(,\d{1,2})?$/.test(text)) return null;
  return Number(text.replace(/\./g, "").replace(",", "."));
}
