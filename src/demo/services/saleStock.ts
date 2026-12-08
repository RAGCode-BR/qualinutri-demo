import type { DemoTables, Row } from '../store/types';
/** Only catalog items with an imported balance participate. Legacy sales are never retroactively deducted. */
export function deductSaleStock(tables: DemoTables, quote: Row<'quotes'>, items: Row<'quote_items'>[]) {
  if (quote.stock_deductions) return;
  const requested = new Map<string,number>();
  for (const item of items) {
    if (!Number.isFinite(item.quantity) || item.quantity <= 0 || !Number.isFinite(Number(item.final_unit_price)) || Number(item.final_unit_price) <= 0) throw new Error('Revise as quantidades e os preços da venda.');
    if(item.product_id) requested.set(item.product_id,(requested.get(item.product_id)??0)+item.quantity);
  }
  const deductions: {id:string;quantity:number}[] = [];
  for (const [id,quantity] of requested) {
    const product = tables.catalog.products.find(p=>p.id===id);
    if (!product?.inventory) continue;
    if (quantity > product.inventory.stock + 1e-8) throw new Error(`Estoque insuficiente de ${product.name}: disponível ${product.inventory.stock.toLocaleString('pt-BR')} ${product.unit}. A venda não foi confirmada.`);
    deductions.push({id,quantity});
  }
  for(const {id} of deductions) for(const list of [tables.catalog.products,tables.catalog.rationProducts,tables.catalog.mineralProducts]) {
    // JSON round trips may separate objects; assign each representation from the same balance.
    const product=list.find(p=>p.id===id);
    if(product?.inventory) product.inventory={...product.inventory};
  }
  for(const {id,quantity} of deductions) {
    const balance=tables.catalog.products.find(p=>p.id===id)!.inventory!.stock - quantity;
    for(const list of [tables.catalog.products,tables.catalog.rationProducts,tables.catalog.mineralProducts]) {
      const p=list.find(p=>p.id===id);if(p?.inventory) p.inventory.stock=Number(balance.toFixed(6));
    }
  }
  quote.stock_deductions=deductions;
}
export function restoreSaleStock(tables: DemoTables,quote:Row<'quotes'>) {
  for(const {id,quantity} of quote.stock_deductions ?? []) {
    const p=tables.catalog.products.find(p=>p.id===id);
    if(!p?.inventory) throw new Error('Produto da venda não está no catálogo; restaure o cadastro antes de cancelar.');
    const balance=p.inventory.stock+quantity;
    for(const list of [tables.catalog.products,tables.catalog.rationProducts,tables.catalog.mineralProducts]) {
      const product=list.find(p=>p.id===id);if(product?.inventory) product.inventory.stock=Number(balance.toFixed(6));
    }
  }
  quote.stock_deductions=[];
}
