import { useEffect, useRef, useState } from "react";
import { useAuth } from "../../app/AuthProvider";
import { getCustomer, listCustomers, type CustomerSummary } from "../../services/customerService";
import type { CalculatorController } from "../calculator/useCalculator";
import { db } from "../../demo/store/db";
import { Select } from "../../components/Select";
import { activeReminder, saleNotes, type SaleNote } from "../../domain/customers/observations";
import { SALE_TYPES, type SaleType } from "../../domain/quotes/saleTerms";
import { toSalesLinks } from "../../domain/customers/salesLinks";
import { listSellers } from "../../services/visitService";
import { CustomerReminder, SaleNotes } from "../customers/CustomerNotes";
import { SaleRegistration } from "./SaleRegistration";
import { SaleCreditNotice } from "./SaleCreditNotice";

/** Escolha do cliente da venda, no topo da Calculadora. */
export function QuoteCustomerPicker({ controller }: { controller: CalculatorController }) {
  const { profile } = useAuth();
  const [customers, setCustomers] = useState<CustomerSummary[]>([]);
  const [error, setError] = useState("");
  const [reminder, setReminder] = useState<string | null>(null);
  const [notes, setNotes] = useState<SaleNote[]>([]);
  const [loaded, setLoaded] = useState(false);
  const canSave = profile?.role === "administrador" || profile?.role === "comercial";
  const { customer, setCustomer } = controller;
  const [sellerNames, setSellerNames] = useState<string[]>([]);
  // O cadastro chega depois da escolha: usa a venda como ela está nessa hora.
  const latest = useRef(controller);
  latest.current = controller;
  // Prazo que veio do cadastro do cliente anterior: não passa para o próximo.
  const filledTerm = useRef("");
  const justChosen = useRef("");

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

  /** Condição de pagamento do cadastro: entra ao escolher o cliente, e numa venda que ainda não tem prazo. */
  function fillPayment(id: string, term: string, mode: string) {
    const sale = latest.current;
    const chosen = justChosen.current === id;
    justChosen.current = "";
    const index = term ? sale.data.paymentTermLabels.indexOf(term) : -1;
    if (index >= 0 && (chosen || (sale.paymentTermIndex === "" && !sale.editingQuote))) {
      filledTerm.current = String(index);
      sale.changePaymentTerm(String(index));
      sale.setPaymentMode(mode === "installments" || mode === "single" ? mode : "");
    } else if (chosen && filledTerm.current !== "" && filledTerm.current === sale.paymentTermIndex) {
      filledTerm.current = "";
      sale.changePaymentTerm("");
      sale.setPaymentMode("");
    }
  }

  // A ficha completa traz o lembrete e as observações do cliente para quem está vendendo.
  const customerId = customer?.id;
  useEffect(() => {
    setReminder(null);
    setNotes([]);
    setSellerNames([]);
    if (!customerId) filledTerm.current = "";
    if (!canSave || !customerId) return;
    let active = true;
    getCustomer(customerId)
      .then(async (full) => {
        if (!active) return;
        setReminder(activeReminder(full, new Date().toLocaleDateString("sv-SE")));
        setNotes(saleNotes(full));
        const links = toSalesLinks(full);
        fillPayment(full.id, links.payment_term, links.payment_mode);
        latest.current.fillCarrier(links.carrier);
        if (!links.seller_id) return;
        const sellers = await listSellers().catch(() => []);
        if (active) setSellerNames([links.seller_id, links.second_seller_id].flatMap((id) => sellers.find((seller) => seller.id === id)?.name ?? []));
      })
      .catch(() => { if (active) setError("Não foi possível carregar a ficha completa do cliente. Tente selecionar novamente."); });
    return () => { active = false; };
  }, [canSave, customerId]);

  if (!canSave) return null;

  // Cliente de uma venda em edição que foi desativado depois: continua vinculado.
  // Enquanto a lista não chega, o cliente escolhido aparece sem a marca "(inativo)".
  const missingCustomer = customer && !customers.some((option) => option.id === customer.id) ? customer : null;
  const inactiveCustomer = missingCustomer;

  function choose(id: string) {
    const selected = customers.find((option) => option.id === id);
    justChosen.current = id;
    if (selected) {
      setCustomer({ id: selected.id, name: selected.legal_name, document: selected.document });
    }
    else if (inactiveCustomer && inactiveCustomer.id === id) setCustomer(inactiveCustomer);
    else setCustomer(null);
  }

  return (
    <section className="panel form-section quote-customer-panel" aria-labelledby="quoteCustomerTitle">
      <h2 className="panel-title" id="quoteCustomerTitle">Cliente</h2>
      <div className="field sale-type-field">
        <label htmlFor="saleType">Tipo de venda</label>
        <Select id="saleType" value={controller.termsForm.saleType} onChange={(value) => controller.changeTerm("saleType", value as SaleType)} options={SALE_TYPES.map(({ value, label }) => ({ value, label }))} />
      </div>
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
            ...customers.map((option) => ({ value: option.id, label: `${option.legal_name}${option.code ? ` · ${option.code}` : ""}` })),
          ]}
        />
        <p className="field-hint">{loaded ? `${customers.length.toLocaleString("pt-BR")} clientes disponíveis do cadastro. Busque por nome ou código.` : "Carregando clientes…"}</p>
        {sellerNames.length > 0 && <p className="field-hint">Vendedor fixo: <strong>{sellerNames[0]}</strong>. A venda sai nesse nome.{sellerNames[1] && <> Vendedor 2: <strong>{sellerNames[1]}</strong>.</>}</p>}
        {reminder && <CustomerReminder text={reminder} />}
        <SaleNotes key={customerId} notes={notes} />
        {customer && <SaleRegistration customerId={customer.id} placeId={customer.placeId} onChange={(placeId) => setCustomer({ ...customer, placeId })} />}
        {customer && <SaleCreditNotice
          customerId={customer.id}
          term={controller.paymentTermIndex === "" ? null : controller.data.paymentTermLabels[Number(controller.paymentTermIndex)] ?? null}
          mode={controller.paymentMode || null}
          total={controller.calculation.grandTotal}
        />}
        {error && <p className="field-error" role="alert">{error}</p>}
      </div>
    </section>
  );
}
