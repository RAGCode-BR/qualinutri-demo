import { calculateDiet, validateFeed } from "./calculations";
import type { NutritionWorkspace } from "./model";

export function workspaceBackup(nutrition: NutritionWorkspace) {
  return { schema: "qualinutri.nutrition-workspace.v1", nutrition: structuredClone(nutrition) };
}

export function readWorkspaceBackup(text: string): NutritionWorkspace {
  if (text.length > 6_000_000) throw new Error("O backup de nutrição excede 6 MB.");
  const file = JSON.parse(text);
  if (file?.schema !== "qualinutri.nutrition-workspace.v1") throw new Error("Selecione um backup de Nutrição/RLM.");
  const state = file.nutrition as NutritionWorkspace;
  for (const key of ["feeds", "diets", "sourceNutrients", "imported"] as const) {
    if (!state || !Array.isArray(state[key]) || state[key].length > 5000) throw new Error("Backup de nutrição inválido.");
    const ids = state[key].map(row => row?.id);
    if (ids.some(id => typeof id !== "string" || !id.trim()) || new Set(ids).size !== ids.length) throw new Error("O backup contém identificadores ausentes ou repetidos.");
  }
  state.feeds.forEach(validateFeed);
  for (const diet of state.diets) {
    if (!Array.isArray(diet.ingredients) || !Array.isArray(diet.nutrientBounds)
      || !["corte", "leite", "concentrado", "usuario"].includes(diet.kind)) throw new Error("Formulação inválida no backup.");
    calculateDiet(diet, state.feeds);
  }
  const strings = (row: object) => Object.values(row).every(value => typeof value === "string");
  for (const nutrient of state.sourceNutrients) {
    if (![nutrient.code, nutrient.name, nutrient.unit, nutrient.storage].every(value => typeof value === "string")) throw new Error("Dicionário inválido no backup.");
  }
  for (const diet of state.imported) {
    if (typeof diet.name !== "string" || typeof diet.fileName !== "string" || !diet.fields || !strings(diet.fields)
      || !Array.isArray(diet.tables) || diet.tables.some(table => typeof table.name !== "string" || !Array.isArray(table.rows)
        || table.rows.some(row => !row || !strings(row)))) throw new Error("Arquivo RLM inválido no backup.");
  }
  return state;
}

/** A restauração é aditiva: cadastros atuais vencem conflitos de identificador. */
export function mergeWorkspace(current: NutritionWorkspace, recovered: NutritionWorkspace): NutritionWorkspace {
  const merge = <T extends { id: string }>(existing: T[], incoming: T[]): T[] => {
    const ids = new Set(existing.map(row => row.id));
    return structuredClone([...existing, ...incoming.filter(row => !ids.has(row.id))]);
  };
  return {
    feeds: merge(current.feeds, recovered.feeds), diets: merge(current.diets, recovered.diets),
    sourceNutrients: merge(current.sourceNutrients, recovered.sourceNutrients), imported: merge(current.imported, recovered.imported),
  };
}
