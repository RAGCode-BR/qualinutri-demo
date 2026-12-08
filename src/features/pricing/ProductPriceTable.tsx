import { ScrollableTable } from "../../components/ScrollableTable";
import { useCommercialData } from "../../app/CommercialDataProvider";
import type { Product } from "../../types/commercial";

type ProductPriceTableProps = {
  products: Product[];
  label: string;
  onEdit?: (product: Product) => void;
  onDelete?: (product: Product) => void;
};

function formatPrice(value: number) {
  return value.toFixed(2).replace(".", ",");
}

export function ProductPriceTable({ products, label, onEdit, onDelete }: ProductPriceTableProps) {
  const { data: { paymentTermLabels } } = useCommercialData();
  const editable = Boolean(onEdit || onDelete);
  const columnCount = paymentTermLabels.length + 4 + (editable ? 1 : 0);
  let currentGroup = "";

  return (
    <ScrollableTable>
      <table className="data-table price-table stack-table stack-grid" aria-label={label}>
        <thead>
          <tr>
            <th scope="col">Produto</th>
            <th scope="col">Unidade</th><th scope="col" className="numeric">Estoque</th><th scope="col" className="numeric">Peso unitário (kg)</th>
            {paymentTermLabels.map((term) => <th scope="col" className="numeric" key={term}>{term}</th>)}
            {editable && <th scope="col"><span className="sr-only">Ações</span></th>}
          </tr>
        </thead>
        <tbody>
          {products.map((product, productIndex) => {
            const showGroup = product.group !== currentGroup;
            currentGroup = product.group;
            return [
              showGroup ? <tr className="table-group" key={`${product.group}-${productIndex}-group`}><th scope="rowgroup" colSpan={columnCount}>{product.group}</th></tr> : null,
              <tr key={product.id ?? product.name}>
                <td className="cell-primary">{product.code && <small>{product.code} · </small>}{product.name}</td>
                <td data-label="Unidade">{product.unit ?? "SC"}</td><td className="numeric" data-label="Estoque">{product.inventory?.stock.toLocaleString("pt-BR") ?? "Não informado"}</td><td className="numeric" data-label="Peso (kg)">{product.weightKg || "Não informado"}</td>
                {product.prices.map((price, index) => <td className="numeric" data-label={paymentTermLabels[index]} key={`${product.name}-${index}`}>{formatPrice(price)}</td>)}
                {editable && (
                  <td className="action-cell">
                    {onEdit && <button type="button" className="row-button" onClick={() => onEdit(product)}>Editar<span className="sr-only"> {product.name}</span></button>}
                    {onDelete && <button type="button" className="row-button is-danger" onClick={() => onDelete(product)}>Excluir<span className="sr-only"> {product.name}</span></button>}
                  </td>
                )}
              </tr>,
            ];
          })}
        </tbody>
      </table>
    </ScrollableTable>
  );
}
