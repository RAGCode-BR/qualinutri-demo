import type { ReleaseReason } from "../../domain/quotes/saleDiscount";
import { formatCurrency, formatPercentage } from "../../utils/formatters";

/** O que o administrador está liberando, em uma frase. */
export function describeReleaseReason(reason: ReleaseReason): string {
  switch (reason.kind) {
    case "discount": return `Desconto de ${formatPercentage(reason.percent)} na venda (${formatCurrency(reason.amount)})`;
    case "anticipated": return "Pagamento antecipado (1,5%)";
    case "below_table": return `${reason.productName}: ${formatCurrency(reason.price)}, abaixo da tabela (${formatCurrency(reason.tablePrice)})`;
    case "no_price": return `${reason.productName}: sem preço na tabela, valor informado pelo vendedor`;
  }
}

/** Resumo curto para o aviso no bloco de desconto. */
export function summarizeReleaseReasons(reasons: readonly ReleaseReason[]): string {
  const parts: string[] = [];
  if (reasons.some((reason) => reason.kind === "discount")) parts.push("desconto");
  if (reasons.some((reason) => reason.kind === "anticipated")) parts.push("pagamento antecipado");
  if (reasons.some((reason) => reason.kind === "below_table")) parts.push("preço abaixo da tabela");
  if (reasons.some((reason) => reason.kind === "no_price")) parts.push("produto sem preço na tabela");
  if (parts.length <= 1) return parts.join("");
  return `${parts.slice(0, -1).join(", ")} e ${parts[parts.length - 1]}`;
}
