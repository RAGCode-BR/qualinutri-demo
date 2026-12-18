import {
  authorizationFits,
  RELEASE_LOCK_MS,
  RELEASE_MAX_FAILURES,
  releasePasswordProblem,
  releaseReasons,
  releaseTerms,
  type DiscountAuthorization,
  type ReleaseItem,
  type ReleaseTerms,
} from "../../domain/quotes/saleDiscount";
import type { QuoteSnapshot } from "../../types/quote";
import * as cloud from "../../services/releasePasswordService";
import { getDemoViewer } from "../app/session";
import { refreshAfterSave } from "../cloud/registrations";
import { DEMO_ADMIN_ID } from "../seed/people";
import { db, simulateLatency } from "../store/db";
import { newId } from "../store/ids";
import { cleanWorkspaceEnabled, cloudWorkspaceEnabled } from "../store/mode";
import type { DemoTables, DemoUser } from "../store/types";
import { openCreditRelease } from "./customerCreditService";
import { nowIso } from "./common";

export const DiscountReleaseError = cloud.DiscountReleaseError;

/** Senha de liberação da demonstração, até o administrador cadastrar a dele. */
export const DEMO_RELEASE_PASSWORD = "1234";

export type ReleaseAdmin = { id: string; name: string; hasPassword: boolean; demoPassword: string | null };

function usesDemoPassword(tables: DemoTables, adminId: string) {
  return !cleanWorkspaceEnabled && adminId === DEMO_ADMIN_ID && !tables.release_passwords?.some((entry) => entry.admin_id === adminId);
}

async function hash(adminId: string, password: string) {
  const bytes = new TextEncoder().encode(`${adminId}:${password}`);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Administradores ativos; só quem tem senha de liberação pode liberar. */
export async function listReleaseAdmins(): Promise<ReleaseAdmin[]> {
  if (cloudWorkspaceEnabled) return cloud.listReleaseAdmins();
  return simulateLatency(() => {
    const tables = db.read();
    return tables.profiles
      .filter((profile) => profile.role === "administrador" && profile.active)
      .map((profile) => {
        const demo = usesDemoPassword(tables, profile.id);
        return {
          id: profile.id,
          name: profile.displayName || profile.login,
          hasPassword: demo || Boolean(tables.release_passwords?.some((entry) => entry.admin_id === profile.id)),
          demoPassword: demo ? DEMO_RELEASE_PASSWORD : null,
        };
      })
      .sort((a, b) => Number(b.hasPassword) - Number(a.hasPassword) || a.name.localeCompare(b.name, "pt-BR"));
  });
}

/** O administrador logado já cadastrou a senha de liberação dele. */
export async function hasOwnReleasePassword(): Promise<boolean> {
  if (cloudWorkspaceEnabled) return cloud.hasOwnReleasePassword();
  const viewer = getDemoViewer();
  return simulateLatency(() => Boolean(db.read().release_passwords?.some((entry) => entry.admin_id === viewer.id)));
}

/** Cada administrador cadastra ou troca a própria senha de liberação. */
export async function setReleasePassword(password: string): Promise<void> {
  if (cloudWorkspaceEnabled) return cloud.setReleasePassword(password);
  const viewer = getDemoViewer();
  if (viewer.role !== "administrador") throw new DiscountReleaseError("Só administradores têm senha de liberação.");
  const problem = releasePasswordProblem(password);
  if (problem) throw new DiscountReleaseError(problem);
  const value = await hash(viewer.id, password);
  await simulateLatency(null);
  db.write((tables) => {
    const list = tables.release_passwords ?? (tables.release_passwords = []);
    const entry = list.find((item) => item.admin_id === viewer.id);
    if (entry) Object.assign(entry, { hash: value, updated_at: nowIso() });
    else list.push({ admin_id: viewer.id, hash: value, updated_at: nowIso() });
  });
}

/** Tentativas erradas por vendedor; como no banco, 5 erros travam por 15 minutos. */
const failures = new Map<string, number[]>();

function recentFailures(userId: string, now: number) {
  const list = (failures.get(userId) ?? []).filter((at) => now - at < RELEASE_LOCK_MS);
  failures.set(userId, list);
  return list;
}

/**
 * Confere a senha de liberação do administrador escolhido. Vale para desconto
 * e para crédito, com a mesma contagem de erros.
 */
async function checkReleasePassword(adminId: string, password: string): Promise<DemoUser> {
  const viewer = getDemoViewer();
  if (viewer.role !== "administrador" && viewer.role !== "comercial") throw new DiscountReleaseError("Seu perfil não pode salvar vendas.");
  const now = Date.now();
  const recent = recentFailures(viewer.id, now);
  if (recent.length >= RELEASE_MAX_FAILURES) {
    const minutes = Math.ceil((RELEASE_LOCK_MS - (now - recent[0])) / 60000);
    throw new DiscountReleaseError(`Muitas tentativas erradas. Tente de novo em ${minutes} min.`);
  }
  const tables = db.read();
  const admin = tables.profiles.find((profile) => profile.id === adminId && profile.role === "administrador" && profile.active);
  const stored = tables.release_passwords?.find((entry) => entry.admin_id === adminId);
  const valid = admin !== undefined && (usesDemoPassword(tables, adminId)
    ? password === DEMO_RELEASE_PASSWORD
    : stored !== undefined && stored.hash === await hash(adminId, password));
  await simulateLatency(null);
  if (!valid || !admin) {
    recent.push(now);
    const left = RELEASE_MAX_FAILURES - recent.length;
    throw new DiscountReleaseError(left > 0 ? `Senha incorreta. ${left === 1 ? "Resta 1 tentativa" : `Restam ${left} tentativas`}.` : "Senha incorreta. Tente de novo em 15 min.");
  }
  failures.delete(viewer.id);
  return admin;
}

/** Confere a senha do administrador e grava a liberação para os valores desta venda. */
export async function authorizeDiscount(input: { adminId: string; password: string; terms: ReleaseTerms }): Promise<DiscountAuthorization> {
  if (cloudWorkspaceEnabled) {
    const released = await cloud.authorizeDiscount(input);
    // As vendas ainda são gravadas neste aparelho e conferem a liberação aqui.
    db.write((current) => { (current.discount_authorizations ??= []).push(released); });
    return released;
  }
  const admin = await checkReleasePassword(input.adminId, input.password);
  const authorization: DiscountAuthorization = {
    id: newId(),
    adminId: admin.id,
    adminName: admin.displayName || admin.login,
    requestedBy: getDemoViewer().id,
    createdAt: nowIso(),
    quoteId: null,
    terms: input.terms,
  };
  db.write((current) => { (current.discount_authorizations ?? (current.discount_authorizations = [])).push(authorization); });
  return authorization;
}

/**
 * Libera a próxima venda que o crédito do cliente bloqueia, com a senha de um
 * administrador: o mesmo que "Liberar uma venda", em nome de quem digitou a senha.
 */
export async function releaseCreditWithPassword(input: { customerId: string; adminId: string; password: string }): Promise<{ adminName: string }> {
  if (cloudWorkspaceEnabled) {
    const released = await cloud.releaseCreditWithPassword(input);
    await refreshAfterSave();
    return released;
  }
  const admin = await checkReleasePassword(input.adminId, input.password);
  if (!db.read().customers.some((customer) => customer.id === input.customerId)) throw new DiscountReleaseError("Cliente não encontrado.");
  db.write((tables) => openCreditRelease(tables, input.customerId, admin.id));
  return { adminName: admin.displayName || admin.login };
}

export async function getDiscountAuthorization(id: string): Promise<DiscountAuthorization | null> {
  return simulateLatency(() => db.read().discount_authorizations?.find((entry) => entry.id === id) ?? null);
}

function releaseItems(snapshot: QuoteSnapshot): ReleaseItem[] {
  return snapshot.items.map((item) => ({
    productId: item.productId,
    paymentTermId: item.paymentTermId,
    productName: item.productName,
    tableUnitPrice: item.tableUnitPrice,
    quantity: item.quantity,
    lineDiscountPercentage: item.lineDiscountPercentage,
    productSubtotal: item.productSubtotal,
  }));
}

/**
 * Recusa a venda com desconto ou preço abaixo da tabela sem a liberação de um
 * administrador (o que o gatilho do banco faz). Administrador logado dispensa.
 * Devolve a liberação a ligar à venda, ou null.
 */
export function requireRelease(tables: DemoTables, snapshot: QuoteSnapshot, quoteId: string | null): DiscountAuthorization | null {
  const viewer = getDemoViewer();
  const items = releaseItems(snapshot);
  if (viewer.role === "administrador" || releaseReasons(items, snapshot.anticipatedPayment, tables.catalog).length === 0) return null;
  const authorization = snapshot.discountAuthorizationId ? tables.discount_authorizations?.find((entry) => entry.id === snapshot.discountAuthorizationId) : undefined;
  const admin = authorization && tables.profiles.find((profile) => profile.id === authorization.adminId && profile.role === "administrador" && profile.active);
  const terms = releaseTerms(items, snapshot.anticipatedPayment, tables.catalog);
  if (!authorization || !admin || !authorizationFits(authorization, { quoteId, requestedBy: viewer.id, terms, now: Date.now() })) {
    throw new DiscountReleaseError("Desconto ou preço abaixo da tabela sem liberação. Peça a senha de um administrador.");
  }
  return authorization;
}

/** Liga a liberação à venda: depois disso ela não serve para outra. */
export function bindRelease(tables: DemoTables, authorization: DiscountAuthorization | null, quoteId: string) {
  if (!authorization) return;
  const stored = tables.discount_authorizations?.find((entry) => entry.id === authorization.id);
  if (stored && stored.quoteId === null) stored.quoteId = quoteId;
}
