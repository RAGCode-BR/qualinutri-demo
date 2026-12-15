import { useState } from "react";
import { Dialog } from "../../components/Dialog";
import { useDemoTables } from "../../demo/app/useDemoTables";
import { customerSuggestion, limitHistory, limitPolicy, readCustomerCredit, saveCustomerCredit, saveLimitPolicy } from "../../demo/services/customerCreditService";
import { creditProblems, limitChanged } from "../../domain/customers/credit";
import { defaultLimitPolicy, needsReview, type LimitPolicy, type LimitSuggestion } from "../../domain/customers/creditLimit";
import { parsePercent } from "../../domain/customers/tax";
import { formatMoneyInput, parseMoney } from "../../domain/money/brazilianMoney";
import { FormField } from "./form/FormField";

const reais = (value: number | null) => value === null ? "sem limite" : `R$ ${formatMoneyInput(value)}`;
const formatMoment = (value: string) => new Date(value).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
const localToday = () => new Date().toLocaleDateString("sv-SE");

/** Limite calculado, com a conta aberta. */
export function LimitSuggestionCard({ suggestion, onUse }: { suggestion: LimitSuggestion; onUse?: (amount: number) => void }) {
  const { amount, reason, steps, missing } = suggestion;
  return <div className="limit-suggestion">
    <div className="limit-suggestion-head">
      <p role="status">{amount === null ? reason : <>Limite sugerido: <strong>{reais(amount)}</strong></>}</p>
      {amount !== null && onUse && <button type="button" className="secondary-button compact-secondary" onClick={() => onUse(amount)}>Usar este limite</button>}
    </div>
    {steps.length > 0 && <dl className="limit-steps">{steps.map((step) => <div key={step.label}><dt>{step.label}</dt><dd>{step.value}</dd></div>)}</dl>}
    {missing.length > 0 && <p className="field-hint">Não informado: {missing.join(", ")}.</p>}
  </div>;
}

/** Quem aprovou cada limite, quando e por quê. */
export function LimitHistory({ customerId }: { customerId: string }) {
  const history = limitHistory(useDemoTables(), customerId);
  if (!history.length) return null;
  return <div className="limit-history">
    <h4>Aprovações do limite</h4>
    <ul className="customer-notes">{history.map((item) => <li key={item.at}>
      <div className="customer-note-head"><span><strong>{item.by}</strong> · <time dateTime={item.at}>{formatMoment(item.at)}</time></span></div>
      <p>{reais(item.limit)}{item.suggested !== null && item.suggested !== item.limit && ` (sugerido: ${reais(item.suggested)})`}{item.reason && `. ${item.reason}`}</p>
    </li>)}</ul>
  </div>;
}

/** Na página de Crédito: a sugestão e a aprovação do limite, sem abrir o cadastro. */
export function LimitReview({ customerId }: { customerId: string }) {
  const tables = useDemoTables();
  const saved = readCustomerCredit(customerId);
  const suggestion = customerSuggestion(tables, customerId);
  const [limit, setLimit] = useState(saved.limit);
  const [reason, setReason] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const credit = { ...saved, limit, limit_reason: reason, reviewed_on: localToday() };
  const differs = limitChanged(credit, saved) && suggestion.amount !== null && parseMoney(limit) !== suggestion.amount;

  async function approve(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    const problems = creditProblems(credit, saved, localToday(), suggestion.amount).filter((problem) => problem.field === "limit" || problem.field === "limit_reason");
    setErrors(limit.trim() ? Object.fromEntries(problems.map((problem) => [problem.field, problem.message])) : { limit: "Informe o limite." });
    setMessage("");
    if (!limit.trim() || problems.length) return;
    setSaving(true);
    try {
      await saveCustomerCredit(customerId, credit);
      setLimit(formatMoneyInput(parseMoney(limit)!));
      setReason("");
      setMessage("Limite aprovado.");
    } catch (failure) {
      setErrors({ limit: failure instanceof Error ? failure.message : "Não foi possível aprovar o limite." });
    }
    setSaving(false);
  }

  return <section className="dash-card" aria-labelledby="limitReviewTitle">
    <header className="dash-card-head"><h2 id="limitReviewTitle">Limite de crédito</h2>{needsReview(saved, localToday()) && <span className="erp-chip is-warn">Reavaliar</span>}</header>
    <LimitSuggestionCard suggestion={suggestion} onUse={(amount) => { setLimit(formatMoneyInput(amount)); setErrors({}); }} />
    <form className="limit-approval" noValidate onSubmit={approve}>
      <FormField id="approvedLimit" label="Limite aprovado (R$)" error={errors.limit}>
        {(props) => <input {...props} autoComplete="off" inputMode="decimal" maxLength={16} value={limit} onChange={(event) => { setLimit(event.target.value); setErrors({}); setMessage(""); }} />}
      </FormField>
      <FormField id="approvedReason" label="Motivo" required={differs} error={errors.limit_reason} hint={differs ? "Obrigatório: o valor é diferente do sugerido." : "Opcional."}>
        {(props) => <input {...props} autoComplete="off" maxLength={300} value={reason} onChange={(event) => { setReason(event.target.value); setErrors({}); }} />}
      </FormField>
      <button type="submit" className="primary-button compact-button" disabled={saving}>{saving ? "Salvando…" : "Aprovar limite"}</button>
    </form>
    {message && <p className="field-hint" role="status">{message}</p>}
    <LimitHistory customerId={customerId} />
  </section>;
}

type RuleKey = keyof LimitPolicy;
const RULES: { key: RuleKey; label: string; hint?: string }[] = [
  { key: "income_share", label: "Parte da renda (%)", hint: "Sobre a renda do mês, já sem o aluguel." },
  { key: "asset_share", label: "Parte do patrimônio (%)", hint: "Sobre o patrimônio, ou terra e gado." },
  { key: "home_bonus", label: "Casa própria: aumenta (%)" },
  { key: "reference_bonus", label: "Referência em dia: aumenta (%)" },
  { key: "reference_penalty", label: "Referência com atraso: reduz (%)" },
  { key: "new_customer_share", label: "Cliente novo recebe (%)", hint: "Parte do valor calculado." },
  { key: "regular_days", label: "Dias até deixar de ser novo", hint: "Comprando e pagando em dia." },
  { key: "max_limit", label: "Teto da sugestão (R$)", hint: "Em branco, sem teto." },
];

const ruleText = (key: RuleKey, value: number | null) => value === null ? "" : key === "max_limit" ? formatMoneyInput(value) : String(value).replace(".", ",");

/** Texto → número da regra; undefined quando não é válido. */
function readRule(key: RuleKey, text: string): number | null | undefined {
  if (key === "max_limit") return text.trim() ? parseMoney(text) ?? undefined : null;
  if (key === "regular_days") return /^\d{1,3}$/.test(text.trim()) ? Number(text) : undefined;
  const value = parsePercent(text);
  return value === null || value > 100 ? undefined : value;
}

export function LimitPolicyDialog({ onClose }: { onClose: () => void }) {
  const tables = useDemoTables();
  const toTexts = (policy: LimitPolicy) => Object.fromEntries(RULES.map(({ key }) => [key, ruleText(key, policy[key])])) as Record<RuleKey, string>;
  const [texts, setTexts] = useState(() => toTexts(limitPolicy(tables)));
  const [invalid, setInvalid] = useState<RuleKey[]>([]);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    const entries = RULES.map(({ key }) => [key, readRule(key, texts[key])] as const);
    const wrong = entries.filter(([, value]) => value === undefined).map(([key]) => key);
    setInvalid(wrong);
    if (wrong.length) { document.getElementById(`limit-rule-${wrong[0]}`)?.focus(); return; }
    setSaving(true);
    try {
      await saveLimitPolicy(Object.fromEntries(entries) as LimitPolicy);
      onClose();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Não foi possível salvar a regra.");
      setSaving(false);
    }
  }

  return <Dialog title="Regra do limite sugerido" description="Muda só as próximas sugestões. Limites já aprovados continuam como estão." onClose={() => { if (!saving) onClose(); }}>
    <form noValidate onSubmit={save}>
      <div className="customer-grid">
        {RULES.map(({ key, label, hint }) => <FormField key={key} id={`limit-rule-${key}`} label={label} className="span-2" hint={hint}
          error={invalid.includes(key) ? (key === "max_limit" ? "Valor inválido. Exemplo: 20.000,00." : key === "regular_days" ? "Use só o número de dias, até 999." : "Informe de 0 a 100.") : undefined}>
          {(props) => <input {...props} autoComplete="off" inputMode="decimal" maxLength={16} value={texts[key]} onChange={(event) => { setTexts({ ...texts, [key]: event.target.value }); setInvalid(invalid.filter((item) => item !== key)); }} />}
        </FormField>)}
      </div>
      {error && <p className="auth-error" role="alert">{error}</p>}
      <div className="dialog-actions">
        <button type="button" className="link-button" disabled={saving} onClick={() => { setTexts(toTexts(defaultLimitPolicy)); setInvalid([]); }}>Voltar aos números iniciais</button>
        <button type="button" className="secondary-button" disabled={saving} onClick={onClose}>Cancelar</button>
        <button type="submit" className="primary-button" disabled={saving}>{saving ? "Salvando…" : "Salvar regra"}</button>
      </div>
    </form>
  </Dialog>;
}
