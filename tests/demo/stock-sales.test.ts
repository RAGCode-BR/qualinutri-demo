import { beforeEach, expect, test, vi } from 'vitest';
import { installMemoryStorage } from './memoryStorage';
import { parseStockPages, type StockPiece } from '../../src/features/products/stockReport';
import { mergeStockCatalog } from '../../src/features/products/stockCatalog';
import { emptyWorkspace } from '../../src/demo/store/empty';
import { deductSaleStock, restoreSaleStock } from '../../src/demo/services/saleStock';
import type { Row } from '../../src/demo/store/types';
const row = {code:'900001',name:'Produto teste 30KG',unit:'SC',stock:10,cost:12.34,totalCost:123.4,price:20,totalPrice:200};
beforeEach(()=>{installMemoryStorage();vi.resetModules();});
test('parser separa custo colado, preserva negativos e não usa custo como preço',()=>{
 const p=(text:string,x:number,right=x+20):StockPiece=>({text,x,right,y:100});
 const parsed=parseStockPages([[p('900001',18),p('Teste 30KG',56),p(' ',268,400),p('SC',266),p('-2,00',370,392),p('12,3400-24,6800',410,491),p('20,00',519,539),p('-40,00',560,593)]]);
 expect(parsed[0]).toMatchObject({stock:-2,cost:12.34,totalCost:-24.68,price:20,totalPrice:-40});
 expect(()=>parseStockPages([[p('900001',18),p('Teste',56)]])).toThrow();
});
test('importação preserva cadastros, unidades, saldo negativo e reimportação não repõe venda',()=>{
 const t=emptyWorkspace();expect(mergeStockCatalog(t.catalog,[row,{...row,code:'900002',unit:'KG',stock:-2,price:0}])).toBe(2);
 expect(t.catalog.paymentTermLabels).toEqual(['À vista']);expect(t.catalog.products[1]).toMatchObject({unit:'KG',weightKg:1,prices:[0],inventory:{stock:-2}});
 t.catalog.products[0].inventory!.stock=8;expect(mergeStockCatalog(t.catalog,[row])).toBe(0);expect(t.catalog.products[0].inventory!.stock).toBe(8);
});
test('confirmação agrega linhas, valida tudo antes da baixa e cancelamento devolve uma vez',()=>{
 const t=emptyWorkspace();mergeStockCatalog(t.catalog,[row,{...row,code:'900002',unit:'KG',stock:3}]);
 const quote={id:'q'} as Row<'quotes'>;
 const item=(id:string,quantity:number)=>({product_id:id,quantity,final_unit_price:20}) as Row<'quote_items'>;
 expect(()=>deductSaleStock(t,quote,[item('stock:900001',7),item('stock:900001',4)])).toThrow('insuficiente');
 expect(t.catalog.products[0].inventory!.stock).toBe(10);
 deductSaleStock(t,quote,[item('stock:900001',2),item('stock:900002',0.5)]);
 expect(t.catalog.products.map(p=>p.inventory!.stock)).toEqual([8,2.5]);
 deductSaleStock(t,quote,[item('stock:900001',2)]);expect(t.catalog.products[0].inventory!.stock).toBe(8);
 restoreSaleStock(t,quote);restoreSaleStock(t,quote);expect(t.catalog.products.map(p=>p.inventory!.stock)).toEqual([10,3]);
});
test('baixa permanece consistente depois da serialização do catálogo',()=>{
 let t=emptyWorkspace();mergeStockCatalog(t.catalog,[row]);t=JSON.parse(JSON.stringify(t));
 deductSaleStock(t,{id:'q'} as Row<'quotes'>,[{product_id:'stock:900001',quantity:2,final_unit_price:20} as Row<'quote_items'>]);
 expect(t.catalog.rationProducts[0].inventory!.stock).toBe(8);expect(t.catalog.products[0].inventory!.stock).toBe(8);
});
