begin;

-- Só administradores escolhem ou trocam o vendedor fixo e o vendedor 2 do cliente.
create or replace function public.customers_protect_sellers()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Sem usuário (importação e manutenção) não há o que conferir.
  if auth.uid() is null or public.is_admin() then return new; end if;
  if new.seller_id is distinct from (case when tg_op = 'UPDATE' then old.seller_id end)
    or new.second_seller_id is distinct from (case when tg_op = 'UPDATE' then old.second_seller_id end) then
    raise exception using errcode = '22023', message = 'Somente administradores podem definir o vendedor do cliente.';
  end if;
  return new;
end;
$$;
revoke all on function public.customers_protect_sellers() from public, anon, authenticated;

create trigger customers_protect_sellers before insert or update on public.customers
  for each row execute function public.customers_protect_sellers();

commit;
