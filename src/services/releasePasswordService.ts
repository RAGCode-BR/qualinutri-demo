import { supabase } from "../lib/supabase";
import { releasePasswordProblem, type DiscountAuthorization, type ReleaseTerms } from "../domain/quotes/saleDiscount";

export class DiscountReleaseError extends Error {
  constructor(message = "Não foi possível liberar o desconto.") {
    super(message);
    this.name = "DiscountReleaseError";
  }
}

export type ReleaseAdmin = { id: string; name: string; hasPassword: boolean; demoPassword: string | null };

function requireClient() {
  if (!supabase) throw new DiscountReleaseError("O sistema está sem conexão com o servidor. Contate o administrador.");
  return supabase;
}

/** Administradores ativos; só quem tem senha de liberação pode liberar. */
export async function listReleaseAdmins(): Promise<ReleaseAdmin[]> {
  const { data, error } = await requireClient().rpc("list_release_admins");
  if (error || !data) throw new DiscountReleaseError("Não foi possível carregar os administradores.");
  return data.map((row) => ({ id: row.id, name: row.name, hasPassword: row.has_password, demoPassword: null }));
}

export async function hasOwnReleasePassword(): Promise<boolean> {
  const { data, error } = await requireClient().rpc("has_release_password");
  if (error) throw new DiscountReleaseError("Não foi possível consultar a senha de liberação.");
  return Boolean(data);
}

/** Cada administrador cadastra ou troca a própria senha de liberação. */
export async function setReleasePassword(password: string): Promise<void> {
  const problem = releasePasswordProblem(password);
  if (problem) throw new DiscountReleaseError(problem);
  const { error } = await requireClient().rpc("set_release_password", { p_password: password });
  if (error) throw new DiscountReleaseError(error.code === "42501" ? "Só administradores têm senha de liberação." : "Não foi possível gravar a senha de liberação.");
}

type AuthorizationRow = { id: string; admin_id: string; admin_name: string; requested_by: string; created_at: string; quote_id: string | null; approved_subtotal: number; approved_concession: number; anticipated_payment: boolean };

function toAuthorization(row: AuthorizationRow): DiscountAuthorization {
  return {
    id: row.id,
    adminId: row.admin_id,
    adminName: row.admin_name,
    requestedBy: row.requested_by,
    createdAt: row.created_at,
    quoteId: row.quote_id,
    terms: { productSubtotal: Number(row.approved_subtotal), concession: Number(row.approved_concession), anticipated: row.anticipated_payment },
  };
}

type PasswordResult = { error?: string; minutes?: number; left?: number };

/** Erro de senha devolvido pelo servidor (a tentativa errada fica gravada, por isso não é exceção). */
function passwordError(result: PasswordResult | null) {
  if (result?.error === "locked") return new DiscountReleaseError(`Muitas tentativas erradas. Tente de novo em ${result.minutes ?? 15} min.`);
  if (result?.error === "password") {
    const left = result.left ?? 0;
    return new DiscountReleaseError(left > 0 ? `Senha incorreta. ${left === 1 ? "Resta 1 tentativa" : `Restam ${left} tentativas`}.` : "Senha incorreta. Tente de novo em 15 min.");
  }
  return null;
}

/** Confere a senha do administrador no servidor e grava a liberação para os valores desta venda. */
export async function authorizeDiscount(input: { adminId: string; password: string; terms: ReleaseTerms }): Promise<DiscountAuthorization> {
  const { data, error } = await requireClient().rpc("authorize_sale_discount", {
    p_admin: input.adminId,
    p_password: input.password,
    p_subtotal: input.terms.productSubtotal,
    p_concession: input.terms.concession,
    p_anticipated: input.terms.anticipated,
  });
  if (error) throw new DiscountReleaseError("Não foi possível liberar o desconto.");
  const result = data as (PasswordResult & { authorization?: AuthorizationRow }) | null;
  const failure = passwordError(result);
  if (failure) throw failure;
  if (!result?.authorization) throw new DiscountReleaseError();
  return toAuthorization(result.authorization);
}

/** Libera a próxima venda que o crédito do cliente bloqueia, com a senha de um administrador. */
export async function releaseCreditWithPassword(input: { customerId: string; adminId: string; password: string }): Promise<{ adminName: string }> {
  const { data, error } = await requireClient().rpc("release_sale_credit", { p_customer: input.customerId, p_admin: input.adminId, p_password: input.password });
  if (error) throw new DiscountReleaseError("Não foi possível liberar a venda.");
  const result = data as (PasswordResult & { admin_name?: string }) | null;
  const failure = passwordError(result);
  if (failure) throw failure;
  return { adminName: result?.admin_name ?? "administrador" };
}

export async function getDiscountAuthorization(id: string): Promise<DiscountAuthorization | null> {
  const { data, error } = await requireClient().rpc("get_discount_authorization", { p_id: id });
  if (error) throw new DiscountReleaseError("Não foi possível consultar a liberação do desconto.");
  const row = (data as AuthorizationRow[] | null)?.[0];
  return row ? toAuthorization(row) : null;
}
