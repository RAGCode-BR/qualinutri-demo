import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { installMemoryStorage } from "./memoryStorage";
import { buildSeed } from "../../src/demo/seed";
import { buildNutrition } from "../../src/demo/nutrition/seed";

beforeEach(() => { installMemoryStorage(); vi.resetModules(); vi.stubEnv("VITE_CLEAN_WORKSPACE", "1"); });
afterEach(() => vi.unstubAllEnvs());

test("limpa dados antigos uma vez, faz backup e preserva integralmente RLM", async () => {
  const old = buildSeed(new Date(2026, 10, 13));
  old.nutrition = buildNutrition();
  old.nutrition.imported.push({ id: "rlm-real", name: "Dieta reunião", fileName: "Dieta reunião.R3F", fields: {}, tables: [] });
  const raw = JSON.stringify({ version: 6, tables: old });
  localStorage.setItem("qualinutri-demo:v1", raw);
  const { db } = await import("../../src/demo/store/db");
  const clean = db.read();
  expect(clean.nutrition).toEqual(old.nutrition);
  expect(clean.customers).toEqual([]);
  expect(clean.quotes).toEqual([]);
  expect(clean.catalog.products).toEqual([]);
  expect(clean.erp.chat).toEqual([]);
  expect(clean.erp.cash?.lines).toEqual([]);
  expect(JSON.parse(localStorage.getItem("qualinutri-backup:before-cleanup")!)["qualinutri-demo:v1"]).toBe(raw);
  db.write(t => { t.seq.quote = 42; });
  vi.resetModules();
  const again = (await import("../../src/demo/store/db")).db;
  expect(again.read().seq.quote).toBe(42);
  expect(again.read().nutrition).toEqual(old.nutrition);
  again.reset();
  expect(again.read().nutrition).toEqual(old.nutrition);
  expect(again.read().customers).toEqual([]);
});

test("não gera exemplos em armazenamento novo nem na nutrição e histórico", async () => {
  const { db } = await import("../../src/demo/store/db");
  expect(db.read().customers).toEqual([]);
  expect((await import("../../src/demo/nutrition/service")).nutritionState().feeds).toEqual([]);
  const { history } = await import("../../src/demo/history/sales");
  expect(history.products).toEqual([]);
  expect(history.documents).toEqual([]);
  expect(history.sellers).toEqual({});
});

test("falha na cópia não apaga o registro antigo", async () => {
  const raw = JSON.stringify({ version: 6, tables: buildSeed(new Date()) });
  localStorage.setItem("qualinutri-demo:v1", raw);
  vi.spyOn(localStorage, "setItem").mockImplementation(() => { throw new Error("quota"); });
  const { db } = await import("../../src/demo/store/db");
  expect(() => db.read()).toThrow("Limpeza interrompida");
  expect(localStorage.getItem("qualinutri-demo:v1")).toBe(raw);
});

test("falha ao persistir uma recuperação mantém a memória e o disco anteriores", async () => {
  const { db } = await import("../../src/demo/store/db");
  const before = structuredClone(db.read());
  const raw = localStorage.getItem("qualinutri-demo:v1");
  vi.spyOn(localStorage, "setItem").mockImplementation(() => { throw new Error("quota"); });
  expect(() => db.write(t => { t.nutrition = buildNutrition(); })).toThrow("Não foi possível salvar");
  expect(db.read()).toEqual(before);
  expect(localStorage.getItem("qualinutri-demo:v1")).toBe(raw);
});
