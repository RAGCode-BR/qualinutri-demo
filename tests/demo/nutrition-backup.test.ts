import { expect, test } from "vitest";
import { buildNutrition } from "../../src/demo/nutrition/seed";
import { workspaceBackup, readWorkspaceBackup, mergeWorkspace } from "../../src/demo/nutrition/workspaceBackup";

test("backup preserva fórmulas, análises, misturadores e dados de origem", () => {
  const state = buildNutrition();
  state.diets[0].mixer = { capacityKg: [1000, 100, 10], assignment: { "nut-milho": 1 }, overrides: {} };
  state.sourceNutrients.push({ id: "rlm:1", code: "PB", name: "Proteína", unit: "% MS", storage: "1" });
  state.imported.push({ id: "rlm:diet:1", name: "Original", fileName: "teste.R3F", fields: { RES_CUSTOMO: "1000" }, tables: [{ name: "AlimDieta.xml", rows: [{ ALIM_ID: "1" }] }] });
  expect(readWorkspaceBackup(JSON.stringify(workspaceBackup(state)))).toEqual(state);
});

test("recuperar novamente não duplica nem sobrescreve edições atuais", () => {
  const recovered = buildNutrition();
  const current = structuredClone(recovered);
  current.diets[0].name = "Minha edição";
  current.feeds[0].pricePerKgNatural = 5;
  recovered.diets.push({ ...recovered.diets[0], id: "outra", name: "Outra fórmula" });
  const merged = mergeWorkspace(current, recovered);
  expect(merged.diets).toHaveLength(2);
  expect(merged.diets[0].name).toBe("Minha edição");
  expect(merged.feeds[0].pricePerKgNatural).toBe(5);
  expect(mergeWorkspace(merged, recovered)).toEqual(merged);
  expect(current.diets).toHaveLength(1);
});

test("rejeita referências quebradas e identificadores duplicados antes de importar", () => {
  const state = buildNutrition();
  state.feeds = [];
  expect(() => readWorkspaceBackup(JSON.stringify(workspaceBackup(state)))).toThrow("Alimento ausente");
  const duplicate = buildNutrition();
  duplicate.diets.push(duplicate.diets[0]);
  expect(() => readWorkspaceBackup(JSON.stringify(workspaceBackup(duplicate)))).toThrow("repetidos");
});
