import type { IeSituation } from "../domain/customers/stateRegistration";
import { supabase } from "../lib/supabase";
import { CustomerServiceError } from "./customerService";

/** Grava o que o SINTEGRA mostrou para uma IE do cliente; o banco guarda quem conferiu e quando. */
export async function saveIeSituation(customerId: string, ie: string, status: IeSituation): Promise<void> {
  if (!supabase) throw new CustomerServiceError("O sistema está sem conexão com o servidor. Contate o administrador.");
  const { error } = await supabase.rpc("set_state_registration_status", { p_customer: customerId, p_registration: ie, p_status: status });
  if (error) throw new CustomerServiceError(error.code === "22023" || error.code === "42501" ? error.message : "Não foi possível gravar a situação da inscrição estadual.");
}
