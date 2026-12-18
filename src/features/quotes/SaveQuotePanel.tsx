import { useEffect, useState } from "react";
import { useAuth } from "../../app/AuthProvider";
import { useCommercialData } from "../../app/CommercialDataProvider";
import { useDemoTables, useDemoVersion } from "../../demo/app/useDemoTables";
import { checkSaleCredit } from "../../demo/services/customerCreditService";
import { saleRegistration } from "../../demo/erp/ie";
import { placeSnapshot } from "../../domain/customers/stateRegistration";
import { createQuoteSnapshot } from "../../domain";
import { createQuote, updateQuote } from "../../services/quoteService";
import { authorizeDiscount, releaseCreditWithPassword } from "../../services/releasePasswordService";
import { formatCurrency } from "../../utils/formatters";
import { describeReleaseReason } from "../calculator/releaseText";
import type { CalculatorController } from "../calculator/useCalculator";
import { ReleasePasswordDialog } from "./ReleasePasswordDialog";

/** O que a senha do administrador vai liberar antes de gravar a venda. */
type PendingRelease = { confirm: boolean; discount: boolean; credit: boolean };

export function SaveQuotePanel({ controller, onSaved }: { controller: CalculatorController; onSaved: (message: string) => void }) {
  const { source } = useCommercialData();
  const { profile } = useAuth();
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  /** Salvamento esperando a senha do administrador. */
  const [awaitingRelease, setAwaitingRelease] = useState<PendingRelease | null>(null);

  const { editingQuote } = controller;
  const canSave = profile?.role === "administrador" || profile?.role === "comercial";
  useEffect(() => {
    if (editingQuote) setMessage("");
  }, [editingQuote]);

  // Trocar o prazo ou o cliente, ou liberar a venda, resolve o aviso que pedia isso.
  const version = useDemoVersion();
  useEffect(() => { setMessage(""); }, [controller.paymentMode, controller.paymentTermIndex, controller.customer, controller.terms, version]);

  // Crédito do cliente: a venda confirmada que ele bloqueia precisa da liberação de um administrador.
  const tables = useDemoTables();
  const term = controller.paymentTermIndex === "" ? null : controller.data.paymentTermLabels[Number(controller.paymentTermIndex)] ?? null;
  const credit = controller.customer
    ? checkSaleCredit(tables, { customerId: controller.customer.id, term, mode: controller.paymentMode || null, total: controller.calculation.grandTotal })
    : null;
  const creditNeeded = !editingQuote && profile?.role !== "administrador" && credit !== null && credit.blocks.length > 0 && !credit.released;

  // Local da venda e IE da nota: sem IE ativa a venda não é confirmada, nem com senha.
  const registration = controller.customer ? saleRegistration(tables, controller.customer.id, controller.customer.placeId) : null;

  if (!canSave) return null;

  // Sem conexão com o servidor os preços podem estar desatualizados: não salva.
  const offline = source !== "supabase";

  async function save(confirm = false, authorizationId?: string, creditReleased = false) {
    if (saving || controller.items.length === 0 || offline) return;
    if (controller.paymentTermIndex === "") {
      setMessage("Escolha o prazo de pagamento no bloco Pagamento.");
      document.getElementById("paymentTerm")?.focus();
      return;
    }
    if (controller.needsPaymentMode && !controller.paymentMode) {
      setMessage("Escolha no bloco Pagamento se o prazo é parcelado ou direto.");
      document.getElementById("paymentMode")?.focus();
      return;
    }
    if (confirm && !controller.customer) { setMessage("Selecione o cliente da venda."); document.getElementById("quoteCustomer")?.focus(); return; }
    if (registration && (confirm ? registration.problem : registration.places.length > 0 && !registration.place)) {
      setMessage(`${confirm ? "Venda bloqueada. " : ""}${registration.problem}`);
      document.getElementById("quoteCustomerTitle")?.scrollIntoView({ block: "start", behavior: "smooth" });
      return;
    }
    if ((controller.freightForm.table || controller.handlingEnabled) && controller.items.some(i=>i.weightKg<=0)) {setMessage("Informe o peso dos produtos antes de calcular frete ou chapa.");return;}
    if (controller.discountProblem) { setMessage(controller.discountProblem); document.getElementById("saleDiscountValue")?.focus(); return; }
    if (controller.termsProblem) {
      setMessage(controller.termsProblem.message);
      document.getElementById({ carrier: "carrierName", expense: "saleExpense", expenseDescription: "saleExpenseDescription" }[controller.termsProblem.field])?.focus();
      return;
    }
    // Desconto, preço abaixo da tabela ou crédito bloqueado: pede a senha de um administrador antes de gravar.
    const discount = !authorizationId && controller.release.needed && !controller.release.authorization;
    const blockedCredit = confirm && !creditReleased && creditNeeded;
    if (discount || blockedCredit) {
      setMessage("");
      setAwaitingRelease({ confirm, discount, credit: blockedCredit });
      return;
    }
    setSaving(true);
    setMessage("");
    const range = controller.freightForm.table === "juara"
      ? controller.data.juaraFreightRates[Number(controller.freightForm.rangeIndex)]?.distance
      : controller.freightForm.table === "regional"
        ? controller.data.regionalFreightRates[Number(controller.freightForm.rangeIndex)]?.location
        : null;
    const snapshot = createQuoteSnapshot({
      items: controller.items,
      calculation: controller.calculation,
      products: controller.data.products,
      paymentTermLabels: controller.data.paymentTermLabels,
      catalog: controller.data,
      anticipatedPayment: controller.anticipatedPayment,
      handlingRatePerTon: Number.parseFloat(controller.handlingRatePerTon) || 0,
      freight: {
        tableName: controller.freightForm.table === "juara" ? "Juara" : controller.freightForm.table === "regional" ? "Regional" : null,
        zone: range ?? null,
        loadType: controller.freightForm.table ? controller.freightForm.loadType : null,
      },
      customer: controller.customer,
      notes: controller.notes,
      paymentMode: controller.paymentMode || null,
    });
    snapshot.terms = controller.terms;
    snapshot.saleDiscount = controller.saleDiscount;
    snapshot.deliveryPlace = registration?.place ? placeSnapshot(registration.place) : null;
    snapshot.discountAuthorizationId = authorizationId ?? controller.release.authorization?.id ?? null;
    try {
      if (editingQuote) {
        await updateQuote(editingQuote.id, snapshot);
        onSaved(`Venda #${editingQuote.number} atualizada. A calculadora foi limpa para uma nova venda.`);
      } else {
        const result = await createQuote({...snapshot,status:confirm ? "approved" : "draft"});
        onSaved(`Venda #${result.quote_number} salva. A calculadora foi limpa para uma nova venda.`);
      }
      controller.resetOrder();
    } catch (saveError) {
      // A liberação não serve mais (venceu ou a venda mudou): a senha é pedida de novo.
      if (saveError instanceof Error && saveError.name === "DiscountReleaseError") controller.setAuthorization(null);
      setMessage(saveError instanceof Error ? saveError.message : editingQuote ? "Não foi possível salvar as alterações da venda." : "Não foi possível salvar a venda.");
    } finally {
      setSaving(false);
    }
  }

  return <section className="save-quote-panel" aria-label="Salvar venda">
    <p className="save-quote-customer">Cliente: <strong>{controller.customer?.name ?? "sem cliente vinculado"}</strong></p>
    {offline && <p className="warning-message save-offline">Não foi possível confirmar os preços atuais. Aguarde a reconexão para salvar.</p>}
    <button type="button" className="primary-button" disabled={saving || controller.items.length === 0 || offline} onClick={() => void save(!editingQuote)}>{saving ? "Salvando…" : editingQuote ? `Salvar alterações no #${editingQuote.number}` : "Confirmar venda"}</button>
    {!editingQuote && <button type="button" className="secondary-button" disabled={saving || !controller.items.length || offline} onClick={()=>void save(false)}>Salvar rascunho</button>}
    {message && <p role="alert" className="auth-error">{message}</p>}
    {awaitingRelease && (
      <ReleasePasswordDialog
        title={awaitingRelease.discount && awaitingRelease.credit ? "Liberar desconto e crédito" : awaitingRelease.credit ? "Liberar venda bloqueada" : "Liberar desconto"}
        reasons={[
          ...(awaitingRelease.discount ? controller.release.reasons.map(describeReleaseReason) : []),
          ...(awaitingRelease.credit ? credit?.blocks ?? [] : []),
        ]}
        summary={awaitingRelease.discount
          ? <>Produtos com desconto: <strong>{formatCurrency(controller.release.terms.productSubtotal)}</strong></>
          : <>Total da venda: <strong>{formatCurrency(controller.calculation.grandTotal)}</strong>. A liberação vale só para esta venda.</>}
        submitLabel={awaitingRelease.confirm ? "Liberar e confirmar" : "Liberar e salvar"}
        onClose={() => setAwaitingRelease(null)}
        onSubmit={async (adminId, password) => {
          const pending = awaitingRelease;
          // Primeiro a liberação que pode falhar pela senha; a segunda usa a mesma senha já conferida.
          if (pending.credit && controller.customer) await releaseCreditWithPassword({ customerId: controller.customer.id, adminId, password });
          let authorizationId: string | undefined;
          if (pending.discount) {
            const authorization = await authorizeDiscount({ adminId, password, terms: controller.release.terms });
            controller.setAuthorization(authorization);
            authorizationId = authorization.id;
          }
          setAwaitingRelease(null);
          void save(pending.confirm, authorizationId, pending.credit);
        }}
      />
    )}
  </section>;
}
