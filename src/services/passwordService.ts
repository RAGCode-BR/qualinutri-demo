import { supabase } from "../lib/supabase";

export class PasswordServiceError extends Error {
  constructor(message = "Não foi possível alterar a senha.") {
    super(message);
    this.name = "PasswordServiceError";
  }
}

export async function changeInitialPassword(password: string): Promise<void> {
  if (!supabase) throw new PasswordServiceError("O sistema está sem conexão com o servidor. Contate o administrador.");
  const { data } = await supabase.auth.getSession();
  const email = data.session?.user.email;
  const { error } = await supabase.functions.invoke("change-initial-password", {
    body: { password },
  });
  if (error) throw new PasswordServiceError();
  // O servidor encerra todas as sessões quando a senha muda: entra de novo com a senha nova.
  const { error: signInError } = email ? await supabase.auth.signInWithPassword({ email, password }) : { error: true };
  if (signInError) await supabase.auth.signOut({ scope: "local" });
}
