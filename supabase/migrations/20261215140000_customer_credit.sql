begin;

-- Aba "Confidencial" do cadastro de clientes. Fica fora de customers porque
-- todo vendedor lê aquela tabela; esta, só administradores.
create table public.customer_credit (
  customer_id uuid primary key references public.customers(id) on delete cascade,
  terms jsonb not null default '{}'::jsonb
    constraint customer_credit_terms_check check (jsonb_typeof(terms) = 'object'),
  release_open boolean not null default false,
  released_at timestamptz,
  released_by uuid references auth.users(id) on delete set null,
  release_quote_number bigint,
  updated_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index customer_credit_released_by_idx on public.customer_credit(released_by);
create index customer_credit_updated_by_idx on public.customer_credit(updated_by);

comment on table public.customer_credit is 'Crédito e travas da venda de cada cliente. Só administradores.';
comment on column public.customer_credit.terms is 'Limite, conceito, risco, avalista, travas, descontos, vencimento e observação. Campos em src/domain/customers/credit.ts.';
comment on column public.customer_credit.release_open is 'Próxima venda bloqueada liberada; vale para uma venda só.';
comment on column public.customer_credit.release_quote_number is 'Venda em que a última liberação foi usada.';

-- Quem liberou e quando vêm do servidor, nunca da tela.
create or replace function public.customer_credit_stamp_release()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.release_open and (tg_op = 'INSERT' or not old.release_open) then
    new.released_at := now();
    new.released_by := auth.uid();
    new.release_quote_number := null;
  elsif tg_op = 'UPDATE' then
    new.released_at := old.released_at;
    -- Nulo só quando o usuário que liberou é excluído.
    new.released_by := case when new.released_by is null then null else old.released_by end;
  else
    new.released_at := null;
    new.released_by := null;
  end if;
  return new;
end;
$$;
revoke all on function public.customer_credit_stamp_release() from public, anon, authenticated;

create trigger customer_credit_stamp_release before insert or update on public.customer_credit
  for each row execute function public.customer_credit_stamp_release();
create trigger customer_credit_set_updated_at before update on public.customer_credit
  for each row execute function public.set_updated_at();
create trigger customer_credit_set_updated_by before update on public.customer_credit
  for each row execute function public.set_updated_by();

alter table public.customer_credit enable row level security;

create policy customer_credit_admin_select on public.customer_credit for select to authenticated
  using ((select public.is_admin()));
create policy customer_credit_admin_insert on public.customer_credit for insert to authenticated
  with check ((select public.is_admin()));
create policy customer_credit_admin_update on public.customer_credit for update to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

revoke all on table public.customer_credit from anon, authenticated;
grant select, insert, update on table public.customer_credit to authenticated;

commit;
