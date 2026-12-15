begin;

-- Sugestão de limite de crédito: números da regra e histórico de aprovações.
create table public.credit_policy (
  id boolean primary key default true check (id),
  rules jsonb not null default '{}'::jsonb
    constraint credit_policy_rules_check check (jsonb_typeof(rules) = 'object'),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
create index credit_policy_updated_by_idx on public.credit_policy(updated_by);
insert into public.credit_policy (id) values (true);

comment on table public.credit_policy is 'Números da sugestão de limite; o que faltar usa o padrão de src/domain/customers/creditLimit.ts. Só administradores.';

create trigger credit_policy_set_updated_at before update on public.credit_policy
  for each row execute function public.set_updated_at();
create trigger credit_policy_set_updated_by before update on public.credit_policy
  for each row execute function public.set_updated_by();

alter table public.credit_policy enable row level security;
create policy credit_policy_admin_select on public.credit_policy for select to authenticated
  using ((select public.is_admin()));
create policy credit_policy_admin_update on public.credit_policy for update to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));
revoke all on table public.credit_policy from anon, authenticated;
grant select, update on table public.credit_policy to authenticated;

alter table public.customer_credit
  add column limit_history jsonb not null default '[]'::jsonb
    constraint customer_credit_limit_history_check check (jsonb_typeof(limit_history) = 'array'),
  add column limit_entry jsonb
    constraint customer_credit_limit_entry_check check (jsonb_typeof(limit_entry) = 'object');

comment on column public.customer_credit.limit_history is 'Aprovações de limite {at, by_id, by, limit, suggested, reason}. Só cresce, pelo gatilho customer_credit_log_limit.';
comment on column public.customer_credit.limit_entry is 'Entrada {suggested, reason} da aprovação; o gatilho a leva para limit_history e esvazia o campo.';

-- Quem aprovou e quando vêm do servidor, e ninguém altera aprovações já registradas.
create or replace function public.customer_credit_log_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old jsonb := case when tg_op = 'UPDATE' then old.terms else '{}'::jsonb end;
begin
  new.limit_history := case when tg_op = 'UPDATE' then old.limit_history else '[]'::jsonb end;
  if new.terms -> 'limit' is distinct from v_old -> 'limit'
    or (new.terms ? 'limit' and new.terms -> 'reviewed_on' is distinct from v_old -> 'reviewed_on') then
    new.limit_history := new.limit_history || jsonb_build_array(jsonb_build_object(
      'at', now(),
      'by_id', auth.uid(),
      'by', coalesce((select nullif(btrim(profile.display_name), '') from public.profiles as profile where profile.id = auth.uid()), 'Sem autor'),
      'limit', new.terms -> 'limit',
      'suggested', new.limit_entry -> 'suggested',
      'reason', coalesce(btrim(new.limit_entry ->> 'reason'), '')
    ));
  end if;
  new.limit_entry := null;
  return new;
end;
$$;
revoke all on function public.customer_credit_log_limit() from public, anon, authenticated;

create trigger customer_credit_log_limit before insert or update on public.customer_credit
  for each row execute function public.customer_credit_log_limit();

commit;
