import type { CustomerAddresses } from "../domain/customers/addresses";
import type { CustomerIdentification } from "../domain/customers/identification";
import type { CustomerObservations } from "../domain/customers/observations";
import type { CustomerPersonal } from "../domain/customers/personal";
import type { CustomerReferences } from "../domain/customers/references";
import type { CustomerSalesLinks } from "../domain/customers/salesLinks";
import type { CustomerTax } from "../domain/customers/tax";

export type CustomerInput = {
  legalName: string;
  tradeName?: string | null;
  document?: string | null;
  phone?: string | null;
  email?: string | null;
  notes?: string | null;
  /** Aba "Identificação"; sem ela, os campos gravados não mudam. */
  identification?: CustomerIdentification;
  /** Aba "Endereço"; sem ela, os endereços gravados não mudam. */
  addresses?: CustomerAddresses;
  /** Aba "Pessoa física"; sem ela, os dados gravados não mudam. */
  personal?: CustomerPersonal;
  /** Aba "Observações"; sem ela, o lembrete e o histórico não mudam. */
  observations?: CustomerObservations;
  /** Aba "Referências"; sem ela, as gravadas não mudam. */
  references?: CustomerReferences;
  /** Aba "Tributação"; sem ela, os dados gravados não mudam. */
  tax?: CustomerTax;
  /** Aba "Tabelas"; sem ela, os vínculos gravados não mudam. */
  salesLinks?: CustomerSalesLinks;
};

export type QuoteCustomerSnapshot = {
  id: string;
  name: string;
  document: string | null;
  /** Local de entrega da venda; ausente, o padrão do cadastro. */
  placeId?: string | null;
};
