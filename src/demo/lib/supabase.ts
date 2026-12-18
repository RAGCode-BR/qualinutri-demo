import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../../types/database.types";

/** Fora do modo nuvem não há servidor, e a biblioteca do Supabase nem entra no pacote publicado. */
export const isSupabaseConfigured = false;
export const supabase: SupabaseClient<Database> | null = null;
