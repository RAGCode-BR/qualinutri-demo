import { DatabaseZap } from "lucide-react";
import { setRealOnly } from "../../demo/realOnly";

export const NO_REAL_TEXT = "Sem histórico de exemplo para exibir";

/** Aviso em telas sem dados do histórico de exemplo. */
export function NoRealData({ compact = false }: { compact?: boolean }) {
  if (compact) return <p className="no-real is-compact"><DatabaseZap size={16} aria-hidden="true" /> {NO_REAL_TEXT}</p>;
  return (
    <section className="no-real" role="status">
      <DatabaseZap size={34} aria-hidden="true" />
      <strong>{NO_REAL_TEXT}</strong>
      <small>O histórico de exemplo (01 a 13/11/2026) está em Início, Vendedores, Relatórios e Produtos.</small>
      <button type="button" className="secondary-button compact-secondary" onClick={() => setRealOnly(false)}>Mostrar também os dados da demonstração</button>
    </section>
  );
}
