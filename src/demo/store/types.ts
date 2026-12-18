import type { CommercialData } from "../../types/commercial";
import type { Database } from "../../types/database.types";
import type { UserProfile } from "../../types/auth";
import type { ChecklistTables } from "../checklist/types";
import type { ErpTables, Settlement } from "../erp/types";

/** changed_at só existe no banco: serve para cada aparelho buscar o que mudou. */
export type Row<T extends keyof Database["public"]["Tables"]> = Omit<Database["public"]["Tables"][T]["Row"], "changed_at"> & (T extends "quote_items" ? { unit_snapshot?: string } : T extends "quotes" ? { stock_deductions?: { id: string; quantity: number }[] } : {});

export type DemoCatalog = CommercialData & {
  anticipatedPercentage: number;
  changeLog: { at: string; who: string; what: string }[];
};

export type DemoUser = UserProfile & { createdAt: string };

export type Payable = {
  id: string;
  supplier: string;
  category: PayableCategory;
  description: string;
  dueDate: string;
  amount: number;
  paidAt: string | null;
  issuedOn?: string;
  createdAt?: string;
  createdBy?: string;
  document?: string;
  documentType?: string;
  costCenter?: string;
  note?: string;
  installment?: { number: number; total: number; group: string };
  settlement?: Settlement;
  /** Conta de onde saiu o pagamento (quando pago pelo sistema). */
  bank?: "sicoob" | "itau" | null;
};

export const PAYABLE_CATEGORIES = ["Matéria-prima", "Manutenção da frota", "Frete", "Serviços", "Energia", "Impostos", "Folha", "Outros"] as const;
export type PayableCategory = (typeof PAYABLE_CATEGORIES)[number];

export type CatalogImport = { id: string; appliedAt: string; fileName: string; kind: string; changes: number; appliedBy: string };

export type DemoTables = {
  nutrition?: import("../nutrition/model").NutritionWorkspace;
  catalog: DemoCatalog;
  profiles: DemoUser[];
  customers: Row<"customers">[];
  /** Crédito e travas da venda (dados antigos não têm). */
  customer_credit?: Row<"customer_credit">[];
  /** Números da sugestão de limite; ausente, valem os padrões. */
  credit_policy?: Row<"credit_policy">;
  customer_properties: Row<"customer_properties">[];
  quotes: Row<"quotes">[];
  /** Senha de liberação de cada administrador, guardada como hash (dados antigos não têm). */
  release_passwords?: { admin_id: string; hash: string; updated_at: string }[];
  /** Liberações de desconto dadas com a senha de um administrador. */
  discount_authorizations?: import("../../domain/quotes/saleDiscount").DiscountAuthorization[];
  quote_items: Row<"quote_items">[];
  visits: Row<"visits">[];
  vehicles: Row<"vehicles">[];
  pallet_settings: Row<"pallet_settings">;
  loads: Row<"loads">[];
  load_items: Row<"load_items">[];
  catalog_imports: CatalogImport[];
  payables: Payable[];
  checklist: ChecklistTables;
  erp: ErpTables;
  seq: { quote: number; load: number };
};
