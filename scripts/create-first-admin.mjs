/**
 * Cria o primeiro administrador do sistema, com senha temporária trocada no primeiro acesso.
 * Uso: SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node scripts/create-first-admin.mjs <login> "<nome>"
 * Recusa se já existir um administrador ativo: os demais usuários são criados na tela Usuários.
 */
import { randomInt } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

const [login = "", name = ""] = process.argv.slice(2).map((value) => value.trim());
const { SUPABASE_URL: url, SUPABASE_SERVICE_ROLE_KEY: key } = process.env;
const fail = (message) => { console.error(message); process.exit(1); };
if (!url || !key) fail("Informe SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY.");
if (!/^[a-z0-9][a-z0-9._-]{2,31}$/.test(login)) fail("Login inválido: de 3 a 32 letras minúsculas, números, ponto, hífen ou sublinhado.");
if (!name) fail("Informe o nome da pessoa.");

const client = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
const { count, error: countError } = await client.from("profiles").select("id", { count: "exact", head: true }).eq("role", "administrador").eq("active", true);
if (countError) fail(`Não foi possível consultar os usuários: ${countError.message}`);
if (count) fail("Já existe um administrador ativo. Crie os demais na tela Usuários.");

// Sem letras e números que se confundem ao ditar.
const letters = "abcdefghjkmnpqrstuvwxyz23456789";
const password = Array.from({ length: 3 }, () => Array.from({ length: 4 }, () => letters[randomInt(letters.length)]).join("")).join("-");
const { data, error } = await client.auth.admin.createUser({
  email: `${login}@login.qualinutri.invalid`, password, email_confirm: true, user_metadata: { login, display_name: name },
});
if (error || !data.user) fail(`Não foi possível criar o usuário: ${error?.message ?? "sem resposta"}`);
const { error: updateError } = await client.from("profiles").update({ role: "administrador", active: true, must_change_password: true }).eq("id", data.user.id);
if (updateError) {
  await client.auth.admin.deleteUser(data.user.id);
  fail(`Não foi possível liberar o acesso: ${updateError.message}`);
}
console.log(`Administrador criado.\nLogin: ${login}\nSenha temporária: ${password}`);
