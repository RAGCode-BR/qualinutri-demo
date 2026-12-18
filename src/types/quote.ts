import type { SaleDiscount } from "../domain/quotes/saleDiscount";
import type { SaleTerms } from "../domain/quotes/saleTerms";
import type { Json } from "./database.types";

export type QuoteStatus = "draft" | "issued" | "approved" | "cancelled" | "expired";

export type QuoteSnapshotItem = {
  displayOrder: number;
  unit?: string;
  productId: string | null;
  paymentTermId: string | null;
  discountRuleId: string | null;
  productName: string;
  categoryName: string | null;
  weightKg: number;
  paymentTerm: string | null;
  tableUnitPrice: number;
  quantity: number;
  lineDiscountPercentage: number;
  anticipatedDiscountPercentage: number;
  totalDiscountPercentage: number;
  finalUnitPrice: number;
  economyPerUnit: number;
  freightPerUnit: number;
  handlingPerUnit: number;
  productSubtotal: number;
  freightSubtotal: number;
  handlingSubtotal: number;
  total: number;
};

export type QuoteSnapshot = {
  status: QuoteStatus;
  calculationVersion: string;
  customerId: string | null;
  customerName: string | null;
  customerDocument: string | null;
  priceTableId: string | null;
  discountTableId: string | null;
  freightTableId: string | null;
  handlingRateTableId: string | null;
  policyVersionId: string | null;
  anticipatedPayment: boolean;
  anticipatedDiscountPercentage: number;
  freightTableName: string | null;
  freightZone: string | null;
  loadType: "fractional" | "closed" | null;
  handlingRatePerTon: number;
  productSubtotal: number;
  freightTotal: number;
  handlingTotal: number;
  economyTotal: number;
  grandTotal: number;
  /** Observações do orçamento; saem no PDF. */
  notes: string | null;
  /** Forma do prazo com duas opções ("30/60 ou 45 dd"): parcelado ou direto. */
  paymentMode: "installments" | "single" | null;
  /** Desconto escolhido na venda (% ou R$); ausente nas vendas antigas. */
  saleDiscount?: SaleDiscount | null;
  /** Liberação do administrador para desconto ou preço abaixo da tabela. */
  discountAuthorizationId?: string | null;
  /** Local de entrega escolhido, com o endereço; define a IE da nota. */
  deliveryPlace?: Json | null;
  /** Tipo de venda, quem paga o frete e despesa; ausentes nas vendas antigas. */
  terms?: SaleTerms | null;
  items: QuoteSnapshotItem[];
};
