import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const assets = join(process.cwd(), "dist", "assets");
const scripts = readdirSync(assets).filter((name) => /\.[cm]?js$/.test(name));
const bundle = scripts.map((name) => readFileSync(join(assets, name), "utf8")).join("\n");
const commercialCanaries = [
  "Quali Engorda 160 RM",
  "Regras comerciais das vendas diretas da fábrica Qualinutri",
  "Brasnorte até 35 km",
];
const leaked = commercialCanaries.filter((value) => bundle.includes(value));
if (leaked.length > 0) {
  throw new Error(`Dados comerciais presentes no bundle público: ${leaked.join(", ")}`);
}
console.log("Bundle público sem o catálogo comercial de referência.");

if (process.argv.includes("--clean-workspace")) {
  const sales = JSON.parse(readFileSync(new URL("../src/demo/history/historico-sintetico.json", import.meta.url), "utf8"));
  const clientNames = new Set(sales.documents.flatMap(({ customer, customerFull }) => [customer, customerFull]));
  const canaries = [...clientNames].filter((name) => name?.length >= 12);
  if (canaries.some((name) => bundle.includes(name))) {
    throw new Error("Dados de exemplo do histórico presentes no bundle limpo.");
  }
  console.log("Bundle limpo sem os dados de exemplo do histórico.");
}

if (process.argv.includes("--cloud-workspace")) {
  if (!/https:\/\/[a-z0-9]+\.supabase\.co/.test(bundle) || !/sb_publishable_[\w-]{20,}/.test(bundle)) {
    throw new Error("Versão com login sem o endereço ou a chave pública do Supabase.");
  }
  const tokens = bundle.match(/eyJ[\w-]+\.(eyJ[\w-]+)\.[\w-]+/g) ?? [];
  const secretToken = tokens.some((token) => Buffer.from(token.split(".")[1], "base64url").toString().includes("service_role"));
  if (secretToken || /sb_secret_[\w-]{10,}/.test(bundle)) throw new Error("Chave secreta do Supabase no bundle público.");
  console.log("Bundle com login: conexão presente e nenhuma chave secreta.");
}
