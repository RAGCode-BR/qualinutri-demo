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
  if (canaries.some((name) => bundle.includes(JSON.stringify(name)))) {
    throw new Error("Dados de exemplo do histórico presentes no bundle limpo.");
  }
  console.log("Bundle limpo sem os dados de exemplo do histórico.");
}
