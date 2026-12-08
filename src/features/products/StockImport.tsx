import { useState } from 'react';
import { db } from '../../demo/store/db';
import { readStockReport, type StockProduct } from './stockReport';
import { mergeStockCatalog } from './stockCatalog';
export function StockImport() {
  const [rows,setRows] = useState<StockProduct[]>([]);
  const [message,setMessage] = useState('');
  const [busy,setBusy] = useState(false);
  async function read(file?: File) {
    if (!file) return;
    setBusy(true);setRows([]);setMessage('');
    try { setRows(await readStockReport(file)); } catch(e) {setMessage(e instanceof Error ? e.message : 'Não foi possível ler o PDF.');} finally {setBusy(false);}
  }
  function apply() {
    try {
      let count=0; db.write(t=>{count=mergeStockCatalog(t.catalog,rows);});
      setMessage(`${count} produtos adicionados. ${rows.length-count} códigos já cadastrados foram preservados.`);setRows([]);
    } catch(e) {setMessage(e instanceof Error ? e.message : 'Não foi possível salvar.');}
  }
  return <details className="panel" style={{padding:20,marginBottom:20}}><summary>Importar catálogo e estoque</summary>
    <p>Selecione o relatório de produtos com custo e venda. Códigos já cadastrados não serão sobrescritos. Os dados ficam neste navegador.</p>
    <input aria-label="PDF de produtos e estoque" type="file" accept="application/pdf,.pdf" disabled={busy} onChange={e=>{void read(e.target.files?.[0]);e.target.value='';}} />
    {busy && <p role="status">Conferindo produtos…</p>}
    {!!rows.length && <><p>{rows.length} produtos · {rows.filter(p=>p.stock<0).length} com estoque negativo · {rows.filter(p=>p.price===0).length} sem preço de venda.</p><p>Unidades: {[...new Set(rows.map(p=>p.unit))].join(', ')}. Valores negativos serão preservados. Preço zerado exige informar o preço na venda. Custo não será usado como preço.</p><button className="primary-button" onClick={apply}>Adicionar produtos ao catálogo</button></>}
    {message && <p role="status">{message}</p>}
  </details>;
}
