export type StockProduct = { code: string; name: string; unit: string; stock: number; cost: number; totalCost: number; price: number; totalPrice: number };
export type StockPiece = { text: string; x: number; y: number; right: number };
const decimal = (s: string) => Number(s.replace(/\./g, "").replace(",", "."));
export function parseStockPages(pages: StockPiece[][]): StockProduct[] {
  const result: StockProduct[] = [];
  for (const pieces of pages) {
    for (const code of pieces.filter(p => p.x < 30 && /^\d{6}$/.test(p.text.trim()))) {
      const row = pieces.filter(p => p.text.trim() && Math.abs(p.y - code.y) < 2);
      const name = row.find(p => p.x > 50 && p.x < 65)?.text.trim();
      const unit = row.find(p => p.x > 260 && p.x < 280)?.text.trim();
      const nums = row.filter(p => p.x > 280).flatMap(p => {
        const digits = p.right > 400 && p.right < 500 ? 4 : 2;
        const values = p.text.match(new RegExp(`-?[\\d.]+,\\d{${digits}}`, "g")) ?? [];
        if (values.join("") !== p.text.replace(/\s/g,"")) return [];
        return values.map((text,index)=>({text,right:p.right-(values.length-index-1)*49.5}));
      }).sort((a,b) => a.right-b.right);
      if (!name || !unit || nums.length !== 5) throw new Error(`Não foi possível conferir as colunas do produto ${code.text}. Nada foi importado.`);
      const [stock,cost,totalCost,price,totalPrice] = nums.map(p => decimal(p.text.trim()));
      if (![stock,cost,totalCost,price,totalPrice].every(Number.isFinite) || price < 0) throw new Error(`Valores inválidos em ${code.text}.`);
      result.push({code:code.text.trim(),name,unit,stock,cost,totalCost,price,totalPrice});
    }
  }
  if (!result.length || new Set(result.map(p=>p.code)).size !== result.length) throw new Error("Relatório sem produtos ou com códigos duplicados.");
  return result;
}
export async function readStockReport(file: File) {
  const [pdfjs, worker] = await Promise.all([import('pdfjs-dist'),import('pdfjs-dist/build/pdf.worker.min.mjs?url')]);
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  const task = pdfjs.getDocument({data:new Uint8Array(await file.arrayBuffer())});
  try {
    const doc = await task.promise;
    const pages: StockPiece[][] = [];
    for (let n=1;n<=doc.numPages;n++) {
      const content = await (await doc.getPage(n)).getTextContent();
      pages.push(content.items.flatMap(i => 'str' in i ? [{text:i.str,x:i.transform[4],y:i.transform[5],right:i.transform[4]+i.width}] : []));
    }
    if (!pages.flat().some(p=>p.text.includes('CUSTO E VENDA'))) throw new Error('Selecione o relatório de produtos com custo e venda.');
    return parseStockPages(pages);
  } finally { await task.destroy(); }
}
