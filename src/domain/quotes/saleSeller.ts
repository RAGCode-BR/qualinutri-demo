/** A quem a venda pertence nos relatórios e no documento: o vendedor fixo do cliente ou, sem ele, quem a criou. */
export const saleSeller = (quote: { seller_id?: string | null; created_by: string | null }) => quote.seller_id ?? quote.created_by;
