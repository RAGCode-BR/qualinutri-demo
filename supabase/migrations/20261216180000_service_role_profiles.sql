-- As funções create-user, reset-user-password e change-initial-password (e o script do
-- primeiro administrador) consultam e alteram o perfil com a chave do servidor.
-- O projeto não concede esse acesso por padrão: libera só o necessário, só nesta tabela.
grant select, update on public.profiles to service_role;
