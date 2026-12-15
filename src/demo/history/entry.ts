/**
 * Atalhos do histórico de exemplo (01–13/11/2026), disponíveis em Relatórios.
 * Cada atalho abre um recorte do exemplo:
 * - vendas-vendedor: Exemplo de documentos, totais por vendedor
 * - vendas-produto:  Exemplo de produtos, produtos vendidos por vendedor
 * - vendas-periodo:  Exemplo de documentos, vendas gerais documento a documento
 * - reconcile:       conferência entre Exemplos de relatórios
 * - scenario:        simulação comercial com produtos de exemplo
 */
export type RealReportId = 'vendas-vendedor' | 'vendas-produto' | 'vendas-periodo';
export type RealTarget =
  | { kind: 'report'; id: RealReportId; seller?: string; product?: string }
  | { kind: 'history'; tab: 'reconcile' | 'scenario' | 'documents' | 'products'; seller?: string; query?: string };

export type RealShortcut = { key: string; label: string; source: string; hint: string; target: RealTarget };

export const REAL_SHORTCUTS: RealShortcut[] = [
  { key: 'sellers', label: 'Vendas por vendedor', source: 'Exemplo de documentos', hint: 'Documentos, KG, SC e líquido', target: { kind: 'report', id: 'vendas-vendedor' } },
  { key: 'products', label: 'Produtos por vendedor', source: 'Exemplo de produtos', hint: 'Quantidade, preço médio e valor', target: { kind: 'report', id: 'vendas-produto' } },
  { key: 'documents', label: 'Vendas gerais', source: 'Exemplo de documentos', hint: 'Cliente, série, emissão e status', target: { kind: 'report', id: 'vendas-periodo' } },
  { key: 'reconcile', label: 'Conferência dos totais', source: 'Exemplos de relatórios', hint: 'Totais, subtotais e diferenças entre os relatórios', target: { kind: 'history', tab: 'reconcile' } },
  { key: 'scenario', label: 'Cenário simulado', source: 'produtos de exemplo', hint: 'Teste vendas com produtos de exemplo e preços informados', target: { kind: 'history', tab: 'scenario' } },
];

let pending: RealTarget | null = null;
const listeners = new Set<(target: RealTarget) => void>();

/** Leva a Relatórios já no relatório de exemplo pedido (funciona mesmo com Relatórios aberto). */
export function openReal(target: RealTarget, navigate: (tab: 'analytics') => void) {
  pending = target;
  listeners.forEach((listener) => listener(target));
  navigate('analytics');
}

/** Destino pedido antes da tela montar; consumido uma vez. */
export function takeRealTarget(): RealTarget | null {
  const target = pending;
  pending = null;
  return target;
}

export function onRealTarget(listener: (target: RealTarget) => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
