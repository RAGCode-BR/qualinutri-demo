import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { history as h, customerName, groupName, sum, scenarioTotal, saveScenario, loadScenarios, SCENARIO_KEY } from '../../src/demo/history/sales';

describe('histórico sintético de vendas', () => {
  it('reconcilia os subtotais de cada vendedor sem misturar KG e SC', () => {
    expect(h.products).toHaveLength(3);
    expect(h.documents).toHaveLength(3);
    expect(sum(h.products.filter(row => row.unit === 'KG'), row => row.quantity)).toBe(12.5);
    expect(sum(h.products.filter(row => row.unit === 'SC'), row => row.quantity)).toBe(2);
    expect(sum(h.products, row => row.value)).toBe(71.25);
    for (const id of ['901', '902'] as const) {
      const products = h.products.filter(row => row.seller === id);
      const documents = h.documents.filter(row => row.seller === id);
      expect(h.productTotals[id]).toEqual([sum(products, row => row.quantity), sum(products, row => row.value)]);
      expect(h.documentTotals[id]).toEqual([
        sum(products, row => row.quantity), documents.length, sum(documents, doc => doc.gross),
        sum(documents, doc => doc.discount), sum(documents, doc => doc.expense), sum(documents, doc => doc.net),
      ]);
      expect(sum(products, row => row.value)).toBe(sum(documents, doc => doc.net));
    }
    expect(h.documents.filter(doc => doc.net < 0).map(doc => doc.net)).toEqual([-40]);
    expect(h.documents.every(doc => !('product' in doc))).toBe(true);
  });

  it('exibe o nome fictício completo quando a coluna do exemplo é abreviada', () => {
    expect(customerName(h.documents[0])).toBe('Cliente Exemplo 1');
    expect(groupName(h.products[0])).toBe('Grupo Exemplo A');
  });
});

describe('cenários isolados', () => {
  beforeEach(() => {
    const map = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (key: string) => map.get(key) ?? null, setItem: (key: string, value: string) => map.set(key, value) });
  });
  afterEach(() => vi.unstubAllGlobals());

  const line = { seller: '901', code: 'DEMO-001', unit: 'KG' as const, quantity: 12.5, price: 2 };
  it('persiste cenário sem alterar armazenamento da demo ou histórico', () => {
    const original = JSON.stringify(h);
    localStorage.setItem('qualinutri-demo:v1', 'dados existentes');
    saveScenario({ id: 'teste', name: 'Teste', lines: [line], createdAt: '2026-11-16' });
    expect(scenarioTotal(loadScenarios()[0].lines)).toBe(25);
    expect(localStorage.getItem('qualinutri-demo:v1')).toBe('dados existentes');
    expect(JSON.stringify(h)).toBe(original);
  });
  it('rejeita unidade trocada, vendedor ausente e números inválidos', () => {
    for (const change of [{ unit: 'SC' as const }, { seller: '999' }, { price: 0 }, { price: Infinity }, { quantity: -1 }]) {
      expect(() => scenarioTotal([{ ...line, ...change }])).toThrow();
    }
    localStorage.setItem(SCENARIO_KEY, '{"invalid":true}');
    expect(loadScenarios()).toEqual([]);
  });
});
