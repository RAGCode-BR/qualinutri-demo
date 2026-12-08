import type { Product } from '../../types/commercial';
import type { DemoCatalog } from '../../demo/store/types';
import type { StockProduct } from './stockReport';
export function mergeStockCatalog(catalog: DemoCatalog, rows: StockProduct[]) {
  const known = new Set(catalog.products.map(p=>p.code).filter(Boolean));
  if (!catalog.paymentTermLabels.length) {
    catalog.paymentTermLabels = ['À vista'];
    catalog.paymentTermIds = ['local-cash'];
    catalog.paymentTerms = [{id:'local-cash',label:'À vista',condition:'À vista',notes:''}];
  }
  let added = 0;
  for (const row of rows) {
    if (known.has(row.code)) continue;
    const weight = row.unit === 'KG' ? 1 : row.unit === 'SC' ? Number(row.name.match(/(\d+(?:[.,]\d+)?)\s*KG\b/i)?.[1]?.replace(',','.')) || 0 : 0;
    const product: Product = {id:`stock:${row.code}`,code:row.code,name:row.name,unit:row.unit,group:`Produtos · ${row.unit}`,weightKg:weight,
      prices:catalog.paymentTermLabels.map((_,i)=>i===0 ? row.price : 0), inventory:{...row,importedAt:new Date().toISOString()}};
    catalog.rationProducts.push(product); known.add(row.code); added++;
  }
  catalog.products = [...catalog.rationProducts,...catalog.mineralProducts];
  return added;
}
