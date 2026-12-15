import type { ProfileRole, UserProfile } from "../../types/auth";

/**
 * Único lugar que diz quem pode o quê no cadastro de clientes e no crédito.
 * As telas usam `can` para mostrar ou esconder; os serviços usam a mesma regra para recusar.
 * Sem servidor isto organiza o uso, mas não protege os dados: quem abre o navegador consegue
 * lê-los. Quando houver servidor, ele deve aplicar esta mesma tabela.
 */
export type Permission =
  | "customers.view"
  | "customers.edit"
  | "customers.documents"
  | "customers.credit"
  /** Apagar uma observação do histórico do cliente. */
  | "customers.deleteNotes"
  /** Excluir um arquivo já guardado na pasta do cliente. */
  | "customers.deleteFiles"
  /** Escolher ou trocar o vendedor fixo e o vendedor 2 do cliente. */
  | "customers.seller"
  /** Definir o limite e o conceito do cliente (etapa de crédito). */
  | "customers.creditLimit"
  /** Liberar uma venda bloqueada por atraso ou limite (etapa de crédito). */
  | "sales.release";

const ROLE_PERMISSIONS: Record<ProfileRole, readonly Permission[]> = {
  administrador: ["customers.view", "customers.edit", "customers.documents", "customers.credit", "customers.deleteNotes", "customers.deleteFiles", "customers.seller", "customers.creditLimit", "sales.release"],
  comercial: ["customers.view", "customers.edit", "customers.documents", "customers.credit"],
  consulta: [],
};

type Viewer = (Pick<UserProfile, "role"> & { active?: boolean }) | null | undefined;

/** Sem usuário, inativo ou com perfil desconhecido: sempre negado. */
export function can(viewer: Viewer, permission: Permission): boolean {
  if (!viewer || viewer.active === false) return false;
  return ROLE_PERMISSIONS[viewer.role]?.includes(permission) ?? false;
}
