import { useState } from "react";
import { useAuth } from "../../app/AuthProvider";
import { useDemoTables } from "../../demo/app/useDemoTables";
import { checkSaleCredit, saleRelease, type SaleToCheck } from "../../demo/services/customerCreditService";
import { can } from "../../domain/access/permissions";
import { releaseCreditWithPassword } from "../../services/releasePasswordService";
import { formatCurrency } from "../../utils/formatters";
import { SaleReleaseBox } from "../customers/CustomerCredit";
import { ReleasePasswordDialog } from "./ReleasePasswordDialog";

/** Avisa quem está vendendo que a venda não poderá ser confirmada, e por quê. */
export function SaleCreditNotice(sale: SaleToCheck) {
  const { profile } = useAuth();
  const tables = useDemoTables();
  const [asking, setAsking] = useState(false);
  const { blocks, released } = checkSaleCredit(tables, sale);
  if (!blocks.length) return null;
  const canRelease = can(profile, "sales.release");
  const releasedBy = released ? saleRelease(tables, sale.customerId).by : null;
  return <div className={`sale-credit${released ? " is-released" : ""}`} role="status">
    <strong>{released ? `Venda liberada${releasedBy ? ` por ${releasedBy}` : ""}, apesar de:` : "Venda bloqueada"}</strong>
    <ul>{blocks.map((reason) => <li key={reason}>{reason}</li>)}</ul>
    {canRelease ? <SaleReleaseBox customerId={sale.customerId} /> : !released && <>
      <p>Um administrador libera esta venda com a senha de liberação, aqui mesmo. Ao confirmar a venda, a senha também é pedida.</p>
      <button type="button" className="secondary-button compact-secondary" onClick={() => setAsking(true)}>Liberar com senha de administrador</button>
    </>}
    {asking && <ReleasePasswordDialog
      title="Liberar venda bloqueada"
      reasons={blocks}
      summary={<>Total da venda: <strong>{formatCurrency(sale.total)}</strong>. A liberação vale para uma venda só.</>}
      submitLabel="Liberar venda"
      onClose={() => setAsking(false)}
      onSubmit={async (adminId, password) => {
        await releaseCreditWithPassword({ customerId: sale.customerId, adminId, password });
        setAsking(false);
      }}
    />}
  </div>;
}
