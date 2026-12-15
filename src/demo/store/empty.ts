import type { DemoTables } from "./types";
import { emptyChecklistTables } from "../checklist/types";
import { emptyBanks, emptyErp } from "../erp/types";
import { DEMO_ADMIN_ID } from "../seed/people";

/** Mantém apenas a sessão local necessária para operar e o acervo de nutrição/RLM. */
export function emptyWorkspace(nutrition?: DemoTables["nutrition"]): DemoTables {
  return {
    profiles: [{ id: DEMO_ADMIN_ID, login: "local", displayName: "Administrador local", role: "administrador", active: true, mustChangePassword: false, createdAt: new Date().toISOString() }],
    catalog: { paymentTermLabels: [], paymentTermIds: [], paymentTerms: [], discountLines: [], rationProducts: [], mineralProducts: [], products: [], juaraFreightRates: [], regionalFreightRates: [], handlingRatePerTon: 0, policyVersion: "", policySections: [], anticipatedPercentage: 0, changeLog: [] },
    customers: [], customer_properties: [], quotes: [], quote_items: [], visits: [], vehicles: [], loads: [], load_items: [], catalog_imports: [], payables: [],
    pallet_settings: { id: true, pallet_weight_kg: 0, bags_per_pallet: {}, updated_at: new Date().toISOString(), updated_by: null },
    checklist: emptyChecklistTables(),
    erp: { ...emptyErp(), banks: emptyBanks(), cash: { start: { daily: 0, safe: 0 }, lines: [], pending: [], sessions: [] }, threads: [], chatReads: {} },
    seq: { quote: 0, load: 0 },
    nutrition: nutrition ? structuredClone(nutrition) : { feeds: [], diets: [], sourceNutrients: [], imported: [] },
  };
}
