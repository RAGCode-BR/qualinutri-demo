begin;

-- Aba "Identificação" do cadastro de clientes. Todos os campos novos são
-- opcionais no banco para não travar cadastros antigos; o que é obrigatório
-- num cadastro novo é conferido pelo sistema (src/domain/customers/identification.ts).
alter table public.customers
  add column code text unique,
  add column kind text not null default 'cliente'
    constraint customers_kind_check check (kind in ('cliente', 'cliente_fornecedor')),
  add column person_type text
    constraint customers_person_type_check check (person_type in ('fisica', 'juridica')),
  add column ie_indicator text
    constraint customers_ie_indicator_check check (ie_indicator in ('contribuinte', 'isento', 'nao_contribuinte')),
  add column state_registration text,
  add column rg text,
  add column rg_issuer text,
  add column rg_state text
    constraint customers_rg_state_check check (rg_state ~ '^[A-Z]{2}$'),
  add column rg_issued_on date,
  add column phone_secondary text,
  add column whatsapp text,
  add column contacts jsonb not null default '[]'::jsonb
    constraint customers_contacts_check check (jsonb_typeof(contacts) = 'array'),
  add column website text,
  add column category text,
  add column activity text,
  add column delivery_region text,
  add column renasem text,
  add column legend_color text
    constraint customers_legend_color_check check (legend_color in ('verde', 'amarelo', 'vermelho', 'azul', 'roxo', 'cinza')),
  add column legend_label text,
  add column registered_on date not null default current_date;

-- Contribuinte de ICMS precisa da inscrição estadual para a nota fiscal.
alter table public.customers
  add constraint customers_taxpayer_registration_check
  check (ie_indicator is distinct from 'contribuinte' or length(trim(coalesce(state_registration, ''))) > 0);

-- Código do cliente (C00001, C00002...): nasce no cadastro e não muda mais.
-- O cliente importado mantém o código original.
create or replace function public.customers_assign_code()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_next bigint;
begin
  if tg_op = 'UPDATE' and old.code is not null then
    new.code := old.code;
    return new;
  end if;

  if new.legacy_code is not null then
    new.code := new.legacy_code;
    return new;
  end if;

  -- Dois cadastros ao mesmo tempo não recebem o mesmo número.
  perform pg_advisory_xact_lock(hashtext('public.customers.code'));
  select coalesce(max(substr(existing.code, 2)::bigint), 0) + 1 into v_next
  from public.customers as existing
  where existing.code ~ '^C[0-9]{1,15}$';
  new.code := 'C' || lpad(v_next::text, greatest(5, length(v_next::text)), '0');
  return new;
end;
$$;

revoke all on function public.customers_assign_code() from public, anon, authenticated;

create trigger customers_assign_code
  before insert or update on public.customers
  for each row execute function public.customers_assign_code();

-- Cadastros que já existiam: data de cadastro original e código.
update public.customers set registered_on = created_at::date where code is null;

create index customers_delivery_region_idx on public.customers(delivery_region) where delivery_region is not null;

comment on column public.customers.ie_indicator is 'Indicador da inscrição estadual na NF-e: contribuinte, isento ou nao_contribuinte.';
comment on column public.customers.category is 'Tipo de cliente/fornecedor do cadastro (ex.: 01 - Não contribuinte de ICMS).';

-- Conferência das regras; desfaz os cadastros de teste no fim.
do $$
declare
  v_first text;
  v_second text;
  v_id uuid;
  v_failed boolean := false;
begin
  begin
    insert into public.customers (legal_name) values ('Teste código 1') returning id, code into v_id, v_first;
    insert into public.customers (legal_name) values ('Teste código 2') returning code into v_second;
    if v_first !~ '^C[0-9]{5,}$' or substr(v_second, 2)::bigint <> substr(v_first, 2)::bigint + 1 then
      raise exception 'código do cliente fora da sequência: % e %', v_first, v_second;
    end if;

    update public.customers set code = 'C99999' where id = v_id returning code into v_second;
    if v_second <> v_first then raise exception 'o código do cliente foi alterado'; end if;

    begin
      update public.customers set ie_indicator = 'contribuinte' where id = v_id;
    exception when check_violation then v_failed := true;
    end;
    if not v_failed then raise exception 'contribuinte sem inscrição estadual foi aceito'; end if;

    raise exception using errcode = 'P0001', message = 'teste-ok';
  exception when others then
    if sqlerrm <> 'teste-ok' then raise; end if;
  end;
end;
$$;

commit;
