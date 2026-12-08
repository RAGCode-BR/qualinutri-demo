import { useEffect, useState } from "react";
import { useAuth } from "../../app/AuthProvider";
import { getCustomer, listCustomers, type CustomerSummary } from "../../services/customerService";
import type { CalculatorController } from "../calculator/useCalculator";
import { db } from "../../demo/store/db";
import { Select } from "../../components/Select";

/** Escolha do cliente da venda, no topo da Calculadora. */
export function QuoteCustomerPicker({ controller }: { controller: CalculatorController }) {
  const { profile } = useAuth();
  const [customers, setCustomers] = useState<CustomerSummary[]>([]);
  const [error, setError] = useState("");
  const [loaded, setLoaded] = useState(false);
  const canSave = profile?.role === "administrador" || profile?.role === "comercial";
  const { customer, setCustomer } = controller;

  useEffect(() => {
    if (!canSave) return;
    let active = true;
    function refresh() {
      void listCustomers().then(rows=>{if(active){setCustomers(rows);setLoaded(true);setError("");}}).catch(()=>{if(active)setError("Não foi possível carregar os clientes.");});
    }
    refresh();
    const unsubscribe = db.subscribe(refresh);
    window.addEventListener('focus',refresh);
    return ()=>{active=false;unsubscribe();window.removeEventListener('focus',refresh);};
  }, [canSave]);

  if (!canSave) return null;

  // Cliente de uma venda em edição que foi desativado depois: continua vinculado.
  // Enquanto a lista não chega, o cliente escolhido aparece sem a marca "(inativo)".
  const missingCustomer = customer && !customers.some((option) => option.id === customer.id) ? customer : null;
  const inactiveCustomer = missingCustomer;

  function choose(id: string) {
    const selected = customers.find((option) => option.id === id);
    if (selected) {
      setCustomer({ id: selected.id, name: selected.legal_name, document: selected.document });
      void getCustomer(selected.id).catch(() => setError("Não foi possível carregar a ficha completa do cliente. Tente selecionar novamente."));
    }
    else if (inactiveCustomer && inactiveCustomer.id === id) setCustomer(inactiveCustomer);
    else setCustomer(null);
  }

  return (
    <section className="panel form-section quote-customer-panel" aria-labelledby="quoteCustomerTitle">
      <h2 className="panel-title" id="quoteCustomerTitle">Cliente</h2>
      <div className="field">
        <label htmlFor="quoteCustomer">Cliente da venda</label>
        <Select
          id="quoteCustomer"
          value={customer?.id ?? ""}
          onChange={choose}
          searchable
          options={[
            { value: "", label: "Sem cliente vinculado" },
            ...(inactiveCustomer ? [{ value: inactiveCustomer.id, label: loaded ? `${inactiveCustomer.name} (inativo)` : inactiveCustomer.name }] : []),
            ...customers.map((option) => ({ value: option.id, label: `${option.legal_name}${option.legacy_code ? ` · ${option.legacy_code}` : ""}` })),
          ]}
        />
        <p className="field-hint">{loaded ? `${customers.length.toLocaleString("pt-BR")} clientes disponíveis do cadastro. Busque por nome ou código.` : "Carregando clientes…"}</p>
        {error && <p className="field-error" role="alert">{error}</p>}
      </div>
    </section>
  );
}
