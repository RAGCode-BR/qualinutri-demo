/**
 * Cadastro na nuvem: login real e clientes no Supabase, iguais em todos os aparelhos.
 * Desligado por padrão; só ligar a versão publicada depois de criar os usuários.
 */
export const cloudWorkspaceEnabled = import.meta.env.VITE_CLOUD_WORKSPACE === "1";

/** Inicia sem exemplos e preserva o acervo RLM na limpeza inicial, local ou online. */
export const cleanWorkspaceEnabled = cloudWorkspaceEnabled || import.meta.env.VITE_CLEAN_WORKSPACE === "1";
