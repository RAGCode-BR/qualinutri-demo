import type { EvidenceRef } from "../checklist/types";

export type BankId = "sicoob" | "itau";

export type Bank = {
  id: BankId;
  name: string;
  balance: number;
  /** Taxa de desconto de duplicatas ao mês (%). */
  monthlyRate: number;
  /** Tarifa fixa por título descontado (R$). */
  feePerTitle: number;
};

/** Título descontado (antecipado) — valor exato, boleto a boleto. */
export type AnticipatedTitle = { key: string; quoteId: string; customer: string; dueDate: string; amount: number; days: number; interest: number; iof: number; fee: number; net: number };
export type Anticipation = { id: string; bank: BankId; date: string; titles: AnticipatedTitle[]; gross: number; interest: number; iof: number; fees: number; net: number };

export type StatementLine = { id: string; bank: BankId; date: string; description: string; amount: number; matched: string | null; suggestion: string | null };

export type IeStatus = "ativa" | "suspensa" | "baixada";
export type IeRecord = { customerId: string; ie: string; status: IeStatus; checkedAt: string; /** Quem conferiu; ausente nos dados da demonstração. */ checkedBy?: string };

export type Invoice = {
  id: string;
  number: number;
  quoteId: string;
  customer: string;
  customerId: string | null;
  value: number;
  date: string;
  status: "autorizada" | "rejeitada" | "cancelada";
  protocol: string | null;
  rejection: string | null;
};

export type Mdfe = { id: string; number: number; loadId: string; vehicle: string; plate: string | null; driver: string; invoices: number[]; date: string; status: "autorizado" | "encerrado" | "cancelado" };

export type FleetRequest = {
  id: string;
  vehicle: string;
  date: string;
  problem: string;
  requestedBy: string;
  quotes: { shop: string; value: number; days: number }[];
  chosen: number | null;
  status: "aguardando" | "aprovado" | "recusado" | "concluido";
  decidedBy: string | null;
  context: string | null;
  /** Fotos do defeito e orçamentos das oficinas anexados no pedido. */
  evidence?: EvidenceRef[];
  /** Conferência (checklist) que originou o pedido, quando houver. */
  checkRecordId?: string | null;
};

export const PAYMENT_METHODS = ["Pix", "Cheque", "Depósito", "Boleto", "Transferência", "Dinheiro", "Cartão débito", "Cartão crédito"] as const;
export type SettlementInput = { method: (typeof PAYMENT_METHODS)[number]; date: string; interest: number; fine: number; discount: number; note: string; cashAccount?: "daily" | "safe"; instrument?: { reference: string; brand: string; due: string; fee: number; installments: number }; creditId?: string; creditAmount?: number };
export type Settlement = SettlementInput & { net: number; by: string; creditKind?: SupplierCredit["kind"] };
export type SupplierCredit = { id: string; supplier: string; kind: "Devolução" | "Adiantamento"; date: string; reference: string; amount: number; remaining: number };
/** Baixa de um título a receber (boleto, Pix ou depósito identificado). */
export type Receipt = { key: string; paidAt: string; bank: BankId | null; amount: number; by: string; pendingIds?: string[]; settlement?: Settlement };
/** Conta a receber lançada à mão, fora de um orçamento (ex.: venda de sucata, aluguel, reembolso). */
export type ExtraReceivable = { id: string; customer: string; description: string; dueDate: string; amount: number; createdAt: string; createdBy: string };

export type Trip = { id: string; vehicle: string; date: string; customer: string; city: string; km: number; tons: number; freightCharged: number; fuel: number; tolls: number; driver: string; incident: string | null };

export type Material = { id: string; name: string; unit: "kg"; stockKg: number; minKg: number; pricePerKg: number; location: string };
export type Formula = { id: string; product: string; ingredients: { material: string; pct: number }[]; version: string; updatedAt: string; author: string };
export type ProductionWeighing = {
  recipeName: string;
  batchKg: number;
  fullBatches: number;
  remainderKg: number;
  stages: { stage: 1 | 2 | 3; rows: { name: string; kg: number; accumulatedKg: number }[] }[];
};
export type ProductionOrder = { id: string; number: number; product: string; bags: number; bagKg: number; status: "planejada" | "em_producao" | "concluida"; date: string; operator: string; formulaIngredients?: { material: string; pct: number }[]; weighing?: ProductionWeighing };
export type FinishedStock = { product: string; bags: number; reserved: number; location: string };

export type Approval = {
  id: string;
  kind: "cadastro" | "credito" | "conserto";
  title: string;
  detail: string;
  requestedBy: string;
  date: string;
  status: "pendente" | "aprovado" | "recusado";
  decidedBy: string | null;
  ref: string | null;
};

export type ChatAttachment = { id: string | null; name: string; type: string; size: number };
export type ChatMessage = { id: string; thread: string; author: string; text: string; at: string; attachments?: ChatAttachment[] };

/** Canal de setor, conversa sobre um cliente ou sobre um assunto (que pode apontar para um orçamento ou carga). */
export type ChatThreadKind = "canal" | "cliente" | "assunto";
export type ChatRef = { type: "quote" | "load"; id: string; label: string };
export type ChatThread = {
  id: string;
  kind: ChatThreadKind;
  title: string;
  customerId: string | null;
  ref: ChatRef | null;
  members: string[];
  createdBy: string;
  createdAt: string;
  closed?: boolean;
};

export type ErpTables = {
  cash?: import("./cash").CashState;
  banks: Bank[];
  anticipations: Anticipation[];
  statement: StatementLine[];
  ie: IeRecord[];
  invoices: Invoice[];
  mdfe: Mdfe[];
  fleetRequests: FleetRequest[];
  trips: Trip[];
  materials: Material[];
  formulas: Formula[];
  orders: ProductionOrder[];
  finished: FinishedStock[];
  approvals: Approval[];
  chat: ChatMessage[];
  /** Baixas manuais de títulos a receber (dados antigos não têm). */
  receipts?: Receipt[];
  supplierCredits?: SupplierCredit[];
  /** Vendas fictícias geradas pela demonstração: só elas simulam o pagamento no vencimento. */
  simulatedSales?: string[];
  /** Contas a receber avulsas (dados antigos não têm). */
  extraReceivables?: ExtraReceivable[];
  /** Conversas (criadas na primeira leitura de dados antigos, ver demo/chat/seed). */
  threads?: ChatThread[];
  /** Última leitura de cada conversa (data e hora). */
  chatReads?: Record<string, string>;
  monthlyGoal: number;
  seq: { invoice: number; mdfe: number; order: number };
};

/** Contas da empresa sem movimento, para o sistema sem dados fictícios poder registrar baixas. */
export function emptyBanks(): Bank[] {
  return [
    { id: "sicoob", name: "Sicoob", balance: 0, monthlyRate: 0, feePerTitle: 0 },
    { id: "itau", name: "Itaú", balance: 0, monthlyRate: 0, feePerTitle: 0 },
  ];
}

export function emptyErp(): ErpTables {
  return { banks: [], anticipations: [], statement: [], ie: [], invoices: [], mdfe: [], fleetRequests: [], trips: [], materials: [], formulas: [], orders: [], finished: [], approvals: [], chat: [], monthlyGoal: 0, seq: { invoice: 0, mdfe: 0, order: 0 } };
}
