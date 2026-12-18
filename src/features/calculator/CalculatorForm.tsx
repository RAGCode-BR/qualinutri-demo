import type { ReactNode } from "react";
import type { CalculatorController } from "./useCalculator";
import { FreightForm } from "./FreightForm";
import { Select } from "../../components/Select";

import { describePaymentTerm, paymentModeLabels, type PaymentMode } from "../../domain/payment/paymentTerm";
import { formatCurrency, formatPercentage } from "../../utils/formatters";
import { SALE_TERM_MAX_LENGTH } from "../../domain/quotes/saleTerms";
import { TYPED_DISCOUNT } from "./calculator.types";
import { summarizeReleaseReasons } from "./releaseText";

type CalculatorFormProps = {
  controller: CalculatorController;
  /** Conteúdo exibido entre o bloco Produto e o bloco Pagamento (a lista de itens). */
  afterProduct?: ReactNode;
};

export function CalculatorForm({ controller, afterProduct }: CalculatorFormProps) {
  const { itemForm } = controller;
  const selectedProduct = controller.data.products[Number(itemForm.productIndex)];
  const unit = itemForm.productIndex === "" ? "SC" : selectedProduct?.unit ?? "SC";
  const { paymentTermLabels, products } = controller.data;
  const editing = controller.editingIndex !== null;
  const termLabel = controller.paymentTermIndex === "" ? "" : paymentTermLabels[Number(controller.paymentTermIndex)] ?? "";

  return (
    <form className="calculator-form" onSubmit={(event) => { event.preventDefault(); controller.submitItem(); }}>
      <fieldset className={`panel form-section${editing ? " is-editing" : ""}`}>
        <legend className="panel-title">{editing ? "Editando produto" : "Produto"}</legend>

        <div className="field">
          <label htmlFor="product">Produto</label>
          <Select
            id="product"
            searchable
            aria-describedby="productHint"
            value={itemForm.productIndex}
            onChange={controller.changeProduct}
            options={[
              { value: "", label: "Informar preço manualmente" },
              ...products.map((product, index) => ({ value: String(index), label: `${product.code ? product.code + " · " : ""}${product.name} · ${product.unit ?? "SC"}` })),
            ]}
          />
          {selectedProduct?.inventory && itemForm.productIndex !== "" && <p className="field-hint">Estoque: {selectedProduct.inventory.stock.toLocaleString("pt-BR")} {unit}. {selectedProduct.inventory.price === 0 && "Sem preço cadastrado: informe o valor de venda."}</p>}
          <p className="field-hint" id="productHint">Opcional. Ao escolher um produto, o preço e o peso são preenchidos. O preço segue o prazo escolhido em Pagamento (à vista, enquanto o prazo não é escolhido).</p>
        </div>

        <div className="form-grid">
          <div className="field">
            <label htmlFor="tablePrice">Preço de tabela</label>
            <div className="input-affix">
              <span aria-hidden="true">R$</span>
              <input id="tablePrice" name="tablePrice" aria-invalid={controller.itemError?.field === "tablePrice" || undefined} aria-describedby={controller.itemError?.field === "tablePrice" ? "itemError" : undefined} type="number" min="0" step="0.01" placeholder="0,00" value={itemForm.tableUnitPrice} onChange={(event) => controller.changeItemField("tableUnitPrice", event.target.value)} />
              <span aria-hidden="true">/{unit}</span>
            </div>
          </div>
          <div className="field">
            <label htmlFor="quantity">Quantidade</label>
            <div className="input-affix">
              <input id="quantity" name="quantity" aria-invalid={controller.itemError?.field === "quantity" || undefined} aria-describedby={controller.itemError?.field === "quantity" ? "itemError" : undefined} type="number" min={["KG","LT"].includes(unit) ? "0.001" : "1"} step={["KG","LT"].includes(unit) ? "any" : "1"} value={itemForm.quantity} onChange={(event) => controller.changeItemField("quantity", event.target.value)} />
              <span aria-hidden="true">{unit}</span>
            </div>
          </div>
          {controller.showManualWeight && (
            <div className="field">
              <label htmlFor="bagWeight">Peso por {unit} (kg)</label>
              <input id="bagWeight" type="number" min="0" step="any" value={itemForm.bagWeightKg} onChange={e=>controller.changeItemField("bagWeightKg",e.target.value)} />
              <p className="field-hint">Se não informado no cadastro, preencha para calcular frete e chapa.</p>
            </div>
          )}
        </div>

        {controller.itemError && <p className="field-error item-error" id="itemError" role="alert">{controller.itemError.message}</p>}
        <div className="form-actions">
          <button id="addItemButton" type="submit" className="primary-button">
            {editing ? "Salvar alterações do produto" : "Adicionar à venda"}
          </button>
          {editing && (
            <button type="button" className="secondary-button" onClick={controller.cancelEditing}>Cancelar edição</button>
          )}
        </div>
      </fieldset>

      {afterProduct}

      <fieldset className="panel form-section">
        <legend className="panel-title">Pagamento</legend>
        <div className="field payment-term-field">
          <label htmlFor="paymentTerm">Prazo de pagamento</label>
          <Select
            id="paymentTerm"
            value={controller.paymentTermIndex}
            onChange={controller.changePaymentTerm}
            placeholder="Selecione o prazo"
            aria-describedby="paymentTermHint"
            options={[
              { value: "", label: "Selecione o prazo" },
              ...paymentTermLabels.map((term, index) => ({ value: String(index), label: term })),
            ]}
          />
          <p className="field-hint" id="paymentTermHint">
            {controller.paymentTermIndex === "" && controller.items.length > 0
              ? "Os preços estão à vista. Escolha o prazo combinado com o cliente: os preços da tabela se ajustam e a venda só salva com o prazo escolhido."
              : "Vale para todos os produtos da venda. Ao trocar, os preços da tabela se ajustam; preços digitados à mão não mudam."}
          </p>
        </div>
        {controller.needsPaymentMode && (
          <div className="field payment-mode-field">
            <span className="field-label" id="paymentModeLabel">Forma do prazo</span>
            <div className="segmented" role="group" aria-labelledby="paymentModeLabel" aria-describedby="paymentModeHint">
              {(["installments", "single"] as PaymentMode[]).map((mode) => (
                <button
                  key={mode}
                  id={mode === "installments" ? "paymentMode" : undefined}
                  type="button"
                  aria-pressed={controller.paymentMode === mode}
                  className={controller.paymentMode === mode ? "is-selected" : undefined}
                  onClick={() => controller.setPaymentMode(mode)}
                >
                  {paymentModeLabels[mode]}
                </button>
              ))}
            </div>
            <p className="field-hint" id="paymentModeHint">
              {describePaymentTerm(termLabel, "installments")} · {describePaymentTerm(termLabel, "single")}. Mesmo preço nas duas formas; sai no PDF da venda.
            </p>
          </div>
        )}
        <label className="check-field" htmlFor="anticipatedPayment">
          <input id="anticipatedPayment" name="anticipatedPayment" type="checkbox" checked={controller.anticipatedPayment} onChange={(event) => controller.setAnticipatedPayment(event.target.checked)} />
          <span>Pagamento antecipado <small>Desconto adicional de 1,5% sobre o pedido. Precisa da senha de um administrador.</small></span>
        </label>
      </fieldset>

      <SaleDiscountFields controller={controller} />

      <FreightForm
        controller={controller}
      />

      <fieldset className="panel form-section">
        <legend className="panel-title">Despesa <span className="panel-title-note">opcional</span></legend>
        <div className="form-grid">
          <div className="field">
            <label htmlFor="saleExpense">Valor da despesa</label>
            <div className="input-affix">
              <span aria-hidden="true">R$</span>
              <input id="saleExpense" type="number" min="0" step="0.01" inputMode="decimal" placeholder="0,00" aria-describedby="saleExpenseHint" value={controller.termsForm.expense} onChange={(event) => controller.changeTerm("expense", event.target.value)} />
            </div>
          </div>
          <div className="field">
            <label htmlFor="saleExpenseDescription">Do que é a despesa</label>
            <input id="saleExpenseDescription" type="text" maxLength={SALE_TERM_MAX_LENGTH} autoComplete="off" value={controller.termsForm.expenseDescription} onChange={(event) => controller.changeTerm("expenseDescription", event.target.value)} />
          </div>
        </div>
        <p className="field-hint" id="saleExpenseHint">Soma no total da venda e sai no PDF, com a descrição. Não entra no desconto.</p>
      </fieldset>
    </form>
  );
}

/** Desconto no total da venda, escolhido na hora: linha da política, % ou R$. */
function SaleDiscountFields({ controller }: { controller: CalculatorController }) {
  const { discountForm, release } = controller;
  const lines = controller.data.discountLines;
  const hasCustomLine = lines.some((line) => line.percentage === null);
  const showTypedOption = !hasCustomLine || discountForm.lineIndex === TYPED_DISCOUNT;
  const economy = controller.calculation.items.reduce((total, item) => total + item.tableUnitPrice * item.quantity * item.lineDiscountPercentage / 100, 0);

  return (
    <fieldset className="panel form-section sale-discount">
      <legend className="panel-title">Desconto na venda</legend>
      <div className="form-grid">
        <div className="field">
          <label htmlFor="saleDiscountLine">Desconto</label>
          <Select
            id="saleDiscountLine"
            value={discountForm.lineIndex}
            onChange={controller.changeDiscountLine}
            aria-describedby="saleDiscountHint"
            options={[
              { value: "", label: "Sem desconto" },
              ...lines.map((line, index) => ({ value: String(index), label: `${line.name}${line.percentage !== null ? ` (${formatPercentage(line.percentage)})` : " (% ou R$)"}` })),
              ...(showTypedOption ? [{ value: TYPED_DISCOUNT, label: "Outro desconto (% ou R$)" }] : []),
            ]}
          />
        </div>
        {controller.discountTyped && (
          <div className="field">
            <span className="field-label" id="saleDiscountModeLabel">Desconto em</span>
            <div className="discount-value">
              <div className="segmented" role="group" aria-labelledby="saleDiscountModeLabel">
                {(["percent", "amount"] as const).map((mode) => (
                  <button key={mode} type="button" aria-pressed={discountForm.mode === mode} className={discountForm.mode === mode ? "is-selected" : undefined} onClick={() => controller.changeDiscountMode(mode)}>
                    {mode === "percent" ? "%" : "R$"}
                  </button>
                ))}
              </div>
              <div className="input-affix">
                {discountForm.mode === "amount" && <span aria-hidden="true">R$</span>}
                <input
                  id="saleDiscountValue"
                  aria-label={discountForm.mode === "percent" ? "Desconto em porcentagem" : "Desconto em reais"}
                  aria-invalid={controller.discountProblem ? true : undefined}
                  aria-describedby={controller.discountProblem ? "saleDiscountError" : "saleDiscountHint"}
                  type="number"
                  min="0"
                  max={discountForm.mode === "percent" ? "99" : undefined}
                  step="0.01"
                  inputMode="decimal"
                  placeholder="0"
                  value={discountForm.value}
                  onChange={(event) => controller.changeDiscountValue(event.target.value)}
                />
                {discountForm.mode === "percent" && <span aria-hidden="true">%</span>}
              </div>
            </div>
          </div>
        )}
      </div>
      {controller.discountProblem
        ? <p className="field-error" id="saleDiscountError" role="alert">{controller.discountProblem}</p>
        : <p className="field-hint" id="saleDiscountHint">
            {controller.discountPercent > 0
              ? `${formatPercentage(controller.discountPercent)} sobre ${formatCurrency(controller.tableSubtotal)} de produtos: ${formatCurrency(economy)} de desconto, igual em todos os itens.`
              : "Vale para o total dos produtos (frete e chapa não têm desconto)."}
          </p>}
      {release.byAdmin && <p className="form-message release-status" role="status">Você é administrador: o desconto sai liberado por você.</p>}
      {release.needed && release.authorization && (
        <p className="form-message release-status" role="status">Liberado por <strong>{release.authorization.adminName}</strong>.</p>
      )}
      {release.needed && !release.authorization && (
        <p className="warning-message release-status" role="status">
          {release.outdated ? "A venda mudou depois da liberação. " : ""}
          Esta venda tem {summarizeReleaseReasons(release.reasons)}: ao salvar, será pedida a senha de um administrador.
        </p>
      )}
    </fieldset>
  );
}
