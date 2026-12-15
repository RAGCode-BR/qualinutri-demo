begin;

-- Liberação de desconto pela senha de um administrador.
-- Todo desconto (linha da política, digitado em % ou R$, e o 1,5% do
-- pagamento antecipado), preço abaixo da tabela e item sem preço na tabela
-- precisam da senha de liberação de um administrador. Administrador logado
-- dispensa. A senha de liberação é separada da senha de acesso.

create extension if not exists pgcrypto with schema extensions;

-- ---------- Senha de liberação (só o hash; ninguém lê pela API) ----------
create table public.release_passwords (
  admin_id uuid primary key references public.profiles(id) on delete cascade,
  password_hash text not null,
  updated_at timestamptz not null default now()
);
alter table public.release_passwords enable row level security;
revoke all on public.release_passwords from public, anon, authenticated;

-- ---------- Liberações dadas ----------
create table public.discount_authorizations (
  id uuid primary key default gen_random_uuid(),
  admin_id uuid not null references public.profiles(id),
  requested_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  -- Ligada à venda no primeiro uso; depois não serve para outra.
  quote_id uuid unique references public.quotes(id) on delete cascade,
  approved_subtotal numeric(16,2) not null check (approved_subtotal >= 0),
  approved_concession numeric(16,2) not null check (approved_concession >= 0),
  anticipated_payment boolean not null
);
create index discount_authorizations_requested_by_idx on public.discount_authorizations(requested_by, created_at desc);
create index discount_authorizations_admin_id_idx on public.discount_authorizations(admin_id);
alter table public.discount_authorizations enable row level security;
revoke all on public.discount_authorizations from public, anon, authenticated;
grant select on public.discount_authorizations to authenticated;
create policy discount_authorizations_select on public.discount_authorizations for select to authenticated
  using (requested_by = (select auth.uid()) or (select public.is_admin()));

-- Tentativas erradas, para travar depois de 5 em 15 minutos.
create table public.discount_authorization_failures (
  id bigint generated always as identity primary key,
  requested_by uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index discount_authorization_failures_idx on public.discount_authorization_failures(requested_by, created_at desc);
alter table public.discount_authorization_failures enable row level security;
revoke all on public.discount_authorization_failures from public, anon, authenticated;

-- ---------- Venda: desconto escolhido e liberação usada ----------
alter table public.quotes
  add column sale_discount jsonb check (
    sale_discount is null or (
      jsonb_typeof(sale_discount) = 'object'
      and sale_discount->>'mode' in ('percent', 'amount')
      and case when jsonb_typeof(sale_discount->'value') = 'number' then (sale_discount->>'value')::numeric > 0 else false end
    )
  ),
  add column discount_authorization_id uuid references public.discount_authorizations(id) on delete set null;
create index quotes_discount_authorization_id_idx on public.quotes(discount_authorization_id);

-- ---------- Funções ----------
create or replace function public.set_release_password(p_password text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Só administradores têm senha de liberação.' using errcode = '42501';
  end if;
  if p_password is null or char_length(p_password) < 4 or char_length(p_password) > 64 then
    raise exception 'A senha de liberação precisa ter de 4 a 64 caracteres.' using errcode = '22023';
  end if;
  insert into public.release_passwords (admin_id, password_hash, updated_at)
  values (auth.uid(), extensions.crypt(p_password, extensions.gen_salt('bf', 8)), now())
  on conflict (admin_id) do update set password_hash = excluded.password_hash, updated_at = excluded.updated_at;
end;
$$;

create or replace function public.has_release_password()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.release_passwords where admin_id = auth.uid());
$$;

-- Administradores ativos, para o vendedor escolher quem libera.
create or replace function public.list_release_admins()
returns table (id uuid, name text, has_password boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.can_manage_sales() then
    raise exception 'Seu perfil não pode salvar vendas.' using errcode = '42501';
  end if;
  return query
    select p.id, coalesce(nullif(btrim(p.display_name), ''), p.login, 'Administrador'),
      exists (select 1 from public.release_passwords r where r.admin_id = p.id)
    from public.profiles p
    where p.role = 'administrador' and p.active
    order by 3 desc, 2;
end;
$$;

-- Confere a senha e grava a liberação para os valores da venda.
-- Erros de senha não interrompem: são gravados e contados.
create or replace function public.authorize_sale_discount(
  p_admin uuid,
  p_password text,
  p_subtotal numeric,
  p_concession numeric,
  p_anticipated boolean
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_failures integer;
  v_oldest timestamptz;
  v_hash text;
  v_name text;
  v_row public.discount_authorizations%rowtype;
begin
  if not public.can_manage_sales() then
    raise exception 'Seu perfil não pode salvar vendas.' using errcode = '42501';
  end if;
  if p_subtotal is null or p_subtotal < 0 or p_concession is null or p_concession < 0 or p_anticipated is null then
    raise exception 'Valores da liberação inválidos.' using errcode = '22023';
  end if;

  select count(*), min(created_at) into v_failures, v_oldest
  from public.discount_authorization_failures
  where requested_by = auth.uid() and created_at > now() - interval '15 minutes';
  if v_failures >= 5 then
    return jsonb_build_object('error', 'locked', 'minutes', greatest(1, ceil(extract(epoch from (v_oldest + interval '15 minutes' - now())) / 60)));
  end if;

  select r.password_hash, coalesce(nullif(btrim(p.display_name), ''), p.login, 'Administrador')
  into v_hash, v_name
  from public.profiles p
  join public.release_passwords r on r.admin_id = p.id
  where p.id = p_admin and p.role = 'administrador' and p.active;

  if v_hash is null or p_password is null or extensions.crypt(p_password, v_hash) <> v_hash then
    insert into public.discount_authorization_failures (requested_by) values (auth.uid());
    return jsonb_build_object('error', 'password', 'left', greatest(0, 4 - v_failures));
  end if;

  delete from public.discount_authorization_failures where requested_by = auth.uid();
  insert into public.discount_authorizations (admin_id, requested_by, approved_subtotal, approved_concession, anticipated_payment)
  values (p_admin, auth.uid(), round(p_subtotal, 2), round(p_concession, 2), p_anticipated)
  returning * into v_row;

  return jsonb_build_object('authorization', to_jsonb(v_row) || jsonb_build_object('admin_name', v_name));
end;
$$;

create or replace function public.get_discount_authorization(p_id uuid)
returns table (
  id uuid, admin_id uuid, admin_name text, requested_by uuid, created_at timestamptz,
  quote_id uuid, approved_subtotal numeric, approved_concession numeric, anticipated_payment boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select a.id, a.admin_id, coalesce(nullif(btrim(p.display_name), ''), p.login, 'Administrador'), a.requested_by, a.created_at,
    a.quote_id, a.approved_subtotal, a.approved_concession, a.anticipated_payment
  from public.discount_authorizations a
  join public.profiles p on p.id = a.admin_id
  where a.id = p_id and public.can_manage_sales();
$$;

revoke all on function public.set_release_password(text) from public, anon, authenticated;
revoke all on function public.has_release_password() from public, anon, authenticated;
revoke all on function public.list_release_admins() from public, anon, authenticated;
revoke all on function public.authorize_sale_discount(uuid, text, numeric, numeric, boolean) from public, anon, authenticated;
revoke all on function public.get_discount_authorization(uuid) from public, anon, authenticated;
grant execute on function public.set_release_password(text) to authenticated;
grant execute on function public.has_release_password() to authenticated;
grant execute on function public.list_release_admins() to authenticated;
grant execute on function public.authorize_sale_discount(uuid, text, numeric, numeric, boolean) to authenticated;
grant execute on function public.get_discount_authorization(uuid) to authenticated;

-- ---------- Trava no banco: venda com desconto precisa da liberação ----------
-- Mesmas regras da tela (src/domain/quotes/saleDiscount.ts). Vale também para
-- quem grava direto na tabela, fora das funções.
create or replace function public.validate_quote_discount_release()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_quote public.quotes%rowtype;
  v_auth public.discount_authorizations%rowtype;
  v_item public.quote_items%rowtype;
  v_quote_id uuid;
  v_reference numeric;
  v_list numeric;
  v_needs boolean := false;
  v_subtotal numeric := 0;
  v_concession numeric := 0;
begin
  if tg_table_name = 'quotes' then
    v_quote_id := new.id;
    -- Só mudança de situação (enviar, confirmar, cancelar) não muda o desconto.
    if tg_op = 'UPDATE'
      and new.product_subtotal is not distinct from old.product_subtotal
      and new.economy_total is not distinct from old.economy_total
      and new.anticipated_payment is not distinct from old.anticipated_payment
      and new.price_table_id is not distinct from old.price_table_id
      and new.discount_authorization_id is not distinct from old.discount_authorization_id then
      return null;
    end if;
  elsif tg_op = 'DELETE' then
    v_quote_id := old.quote_id;
  else
    v_quote_id := new.quote_id;
  end if;

  select * into v_quote from public.quotes where id = v_quote_id;
  if not found or public.is_admin() then return null; end if;

  v_needs := v_quote.anticipated_payment;
  for v_item in select * from public.quote_items where quote_id = v_quote_id loop
    -- Preço do prazo; sem ele, o à vista. Sem nenhum, o vendedor é quem disse o preço.
    select pp.unit_price into v_reference from public.product_prices pp
      where pp.price_table_id = v_quote.price_table_id and pp.product_id = v_item.product_id
        and pp.payment_term_id = v_item.payment_term_id and pp.unit_price > 0;
    if v_reference is null then
      select pp.unit_price into v_reference from public.product_prices pp
        join public.payment_terms pt on pt.id = pp.payment_term_id
        where pp.price_table_id = v_quote.price_table_id and pp.product_id = v_item.product_id
          and lower(btrim(pt.label)) = 'à vista' and pp.unit_price > 0
        limit 1;
    end if;
    if v_item.product_id is null or v_reference is null then
      v_needs := true;
      v_list := v_item.table_unit_price;
    elsif round(v_item.table_unit_price, 2) < round(v_reference, 2) then
      v_needs := true;
      v_list := v_reference;
    else
      v_list := v_item.table_unit_price;
    end if;
    if v_item.line_discount_percentage > 0 then v_needs := true; end if;
    v_subtotal := v_subtotal + v_item.product_subtotal;
    v_concession := v_concession + v_list * v_item.quantity - v_item.product_subtotal;
    v_reference := null;
  end loop;

  if not v_needs then return null; end if;
  if v_quote.discount_authorization_id is null then
    raise exception 'Desconto ou preço abaixo da tabela sem liberação. Peça a senha de um administrador.' using errcode = '42501';
  end if;

  select * into v_auth from public.discount_authorizations where id = v_quote.discount_authorization_id for update;
  if not found or not exists (select 1 from public.profiles where id = v_auth.admin_id and role = 'administrador' and active) then
    raise exception 'A liberação do desconto não vale mais. Peça a senha de um administrador.' using errcode = '42501';
  end if;
  if v_auth.quote_id is null then
    if v_auth.requested_by is distinct from auth.uid() or v_auth.created_at < now() - interval '2 hours' then
      raise exception 'A liberação do desconto venceu ou é de outro vendedor. Peça a senha de novo.' using errcode = '42501';
    end if;
    update public.discount_authorizations set quote_id = v_quote_id where id = v_auth.id;
  elsif v_auth.quote_id <> v_quote_id then
    raise exception 'Esta liberação já foi usada em outra venda. Peça a senha de novo.' using errcode = '42501';
  end if;
  if v_auth.anticipated_payment <> v_quote.anticipated_payment
    or abs(v_auth.approved_subtotal - round(v_subtotal, 2)) > 0.01
    or round(v_concession, 2) > v_auth.approved_concession + 0.01 then
    raise exception 'A venda mudou depois da liberação do desconto. Peça a senha de novo.' using errcode = '42501';
  end if;
  return null;
end;
$$;

revoke all on function public.validate_quote_discount_release() from public, anon, authenticated;

create constraint trigger quotes_validate_discount_release
  after insert or update on public.quotes
  deferrable initially deferred
  for each row execute function public.validate_quote_discount_release();

create constraint trigger quote_items_validate_discount_release
  after insert or update or delete on public.quote_items
  deferrable initially deferred
  for each row execute function public.validate_quote_discount_release();

-- create_quote e update_quote passam a gravar o desconto da venda e a liberação (mesma lógica de antes).
create or replace function public.create_quote(
  p_quote jsonb,
  p_items jsonb
)
returns table (id uuid, quote_number bigint)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_quote_id uuid;
  v_quote_number bigint;
begin
  if not public.can_manage_sales() then
    raise exception 'Somente usuários comerciais e administradores podem salvar orçamentos.' using errcode = '42501';
  end if;
  if jsonb_typeof(p_quote) <> 'object' then
    raise exception 'quote payload must be an object';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'quote must contain at least one item';
  end if;

  insert into public.quotes (
    status,
    customer_id,
    customer_name_snapshot,
    customer_document_snapshot,
    price_table_id,
    discount_table_id,
    freight_table_id,
    handling_rate_table_id,
    policy_version_id,
    calculation_version,
    anticipated_payment,
    anticipated_discount_percentage,
    freight_table_name_snapshot,
    freight_zone_snapshot,
    load_type_snapshot,
    handling_rate_per_ton_snapshot,
    product_subtotal,
    freight_total,
    handling_total,
    economy_total,
    grand_total,
    expires_at,
    notes,
    payment_mode,
    sale_discount,
    discount_authorization_id
  ) values (
    'draft',
    nullif(p_quote->>'customer_id', '')::uuid,
    p_quote->>'customer_name_snapshot',
    p_quote->>'customer_document_snapshot',
    nullif(p_quote->>'price_table_id', '')::uuid,
    nullif(p_quote->>'discount_table_id', '')::uuid,
    nullif(p_quote->>'freight_table_id', '')::uuid,
    nullif(p_quote->>'handling_rate_table_id', '')::uuid,
    nullif(p_quote->>'policy_version_id', '')::uuid,
    coalesce(p_quote->>'calculation_version', 'legacy-html-v1'),
    coalesce((p_quote->>'anticipated_payment')::boolean, false),
    coalesce((p_quote->>'anticipated_discount_percentage')::numeric, 0),
    p_quote->>'freight_table_name_snapshot',
    p_quote->>'freight_zone_snapshot',
    p_quote->>'load_type_snapshot',
    coalesce((p_quote->>'handling_rate_per_ton_snapshot')::numeric, 0),
    (p_quote->>'product_subtotal')::numeric,
    (p_quote->>'freight_total')::numeric,
    (p_quote->>'handling_total')::numeric,
    (p_quote->>'economy_total')::numeric,
    (p_quote->>'grand_total')::numeric,
    nullif(p_quote->>'expires_at', '')::timestamptz,
    nullif(btrim(coalesce(p_quote->>'notes', '')), ''),
    nullif(p_quote->>'payment_mode', ''),
    case when jsonb_typeof(p_quote->'sale_discount') = 'object' then p_quote->'sale_discount' end,
    nullif(p_quote->>'discount_authorization_id', '')::uuid
  )
  returning quotes.id, quotes.quote_number into v_quote_id, v_quote_number;

  insert into public.quote_items (
    quote_id,
    display_order,
    product_id,
    payment_term_id,
    discount_rule_id,
    product_name_snapshot,
    category_name_snapshot,
    weight_kg_snapshot,
    payment_term_snapshot,
    table_unit_price,
    quantity,
    line_discount_percentage,
    anticipated_discount_percentage,
    total_discount_percentage,
    final_unit_price,
    economy_per_unit,
    freight_per_unit,
    handling_per_unit,
    product_subtotal,
    freight_subtotal,
    handling_subtotal,
    total
  )
  select
    v_quote_id,
    coalesce((item.value->>'display_order')::integer, item.ordinality::integer - 1),
    nullif(item.value->>'product_id', '')::uuid,
    nullif(item.value->>'payment_term_id', '')::uuid,
    nullif(item.value->>'discount_rule_id', '')::uuid,
    item.value->>'product_name_snapshot',
    item.value->>'category_name_snapshot',
    (item.value->>'weight_kg_snapshot')::numeric,
    item.value->>'payment_term_snapshot',
    (item.value->>'table_unit_price')::numeric,
    (item.value->>'quantity')::integer,
    (item.value->>'line_discount_percentage')::numeric,
    (item.value->>'anticipated_discount_percentage')::numeric,
    (item.value->>'total_discount_percentage')::numeric,
    (item.value->>'final_unit_price')::numeric,
    (item.value->>'economy_per_unit')::numeric,
    (item.value->>'freight_per_unit')::numeric,
    (item.value->>'handling_per_unit')::numeric,
    (item.value->>'product_subtotal')::numeric,
    (item.value->>'freight_subtotal')::numeric,
    (item.value->>'handling_subtotal')::numeric,
    (item.value->>'total')::numeric
  from jsonb_array_elements(p_items) with ordinality as item(value, ordinality);

  return query select v_quote_id, v_quote_number;
end;
$$;

revoke all on function public.create_quote(jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.create_quote(jsonb, jsonb) to authenticated;

create or replace function public.update_quote(
  p_quote_id uuid,
  p_quote jsonb,
  p_items jsonb
)
returns table (id uuid, quote_number bigint)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status text;
  v_quote_number bigint;
  v_owner uuid;
  v_customer uuid;
begin
  if not public.can_manage_sales() then
    raise exception 'Somente usuários comerciais e administradores podem editar orçamentos.' using errcode = '42501';
  end if;
  if jsonb_typeof(p_quote) <> 'object' then
    raise exception 'quote payload must be an object';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'O orçamento precisa ter ao menos um item.' using errcode = '22023';
  end if;

  select quotes.status, quotes.quote_number, quotes.created_by, quotes.customer_id
  into v_status, v_quote_number, v_owner, v_customer
  from public.quotes
  where quotes.id = p_quote_id
  for update;

  if v_status is null then
    raise exception 'Orçamento não encontrado.' using errcode = 'P0002';
  end if;
  if v_status not in ('draft', 'issued') then
    raise exception 'Só orçamentos em rascunho ou enviados podem ser editados. Para refazer, duplique o orçamento.' using errcode = '22023';
  end if;
  if not public.is_admin() and v_owner is distinct from auth.uid() then
    raise exception 'Você só pode editar os seus orçamentos.' using errcode = '42501';
  end if;
  if nullif(p_quote->>'customer_id', '')::uuid is distinct from v_customer
    and exists (select 1 from public.visits where visits.quote_id = p_quote_id) then
    raise exception 'Este orçamento está vinculado a uma visita: o cliente não pode ser trocado.' using errcode = '22023';
  end if;

  update public.quotes set
    customer_id = nullif(p_quote->>'customer_id', '')::uuid,
    customer_name_snapshot = p_quote->>'customer_name_snapshot',
    customer_document_snapshot = p_quote->>'customer_document_snapshot',
    price_table_id = nullif(p_quote->>'price_table_id', '')::uuid,
    discount_table_id = nullif(p_quote->>'discount_table_id', '')::uuid,
    freight_table_id = nullif(p_quote->>'freight_table_id', '')::uuid,
    handling_rate_table_id = nullif(p_quote->>'handling_rate_table_id', '')::uuid,
    policy_version_id = nullif(p_quote->>'policy_version_id', '')::uuid,
    anticipated_payment = coalesce((p_quote->>'anticipated_payment')::boolean, false),
    anticipated_discount_percentage = coalesce((p_quote->>'anticipated_discount_percentage')::numeric, 0),
    freight_table_name_snapshot = p_quote->>'freight_table_name_snapshot',
    freight_zone_snapshot = p_quote->>'freight_zone_snapshot',
    load_type_snapshot = p_quote->>'load_type_snapshot',
    handling_rate_per_ton_snapshot = coalesce((p_quote->>'handling_rate_per_ton_snapshot')::numeric, 0),
    product_subtotal = (p_quote->>'product_subtotal')::numeric,
    freight_total = (p_quote->>'freight_total')::numeric,
    handling_total = (p_quote->>'handling_total')::numeric,
    economy_total = (p_quote->>'economy_total')::numeric,
    grand_total = (p_quote->>'grand_total')::numeric,
    notes = nullif(btrim(coalesce(p_quote->>'notes', '')), ''),
    payment_mode = nullif(p_quote->>'payment_mode', ''),
    sale_discount = case when jsonb_typeof(p_quote->'sale_discount') = 'object' then p_quote->'sale_discount' end,
    discount_authorization_id = nullif(p_quote->>'discount_authorization_id', '')::uuid
  where quotes.id = p_quote_id;

  delete from public.quote_items where quote_items.quote_id = p_quote_id;

  insert into public.quote_items (
    quote_id,
    display_order,
    product_id,
    payment_term_id,
    discount_rule_id,
    product_name_snapshot,
    category_name_snapshot,
    weight_kg_snapshot,
    payment_term_snapshot,
    table_unit_price,
    quantity,
    line_discount_percentage,
    anticipated_discount_percentage,
    total_discount_percentage,
    final_unit_price,
    economy_per_unit,
    freight_per_unit,
    handling_per_unit,
    product_subtotal,
    freight_subtotal,
    handling_subtotal,
    total
  )
  select
    p_quote_id,
    coalesce((item.value->>'display_order')::integer, item.ordinality::integer - 1),
    nullif(item.value->>'product_id', '')::uuid,
    nullif(item.value->>'payment_term_id', '')::uuid,
    nullif(item.value->>'discount_rule_id', '')::uuid,
    item.value->>'product_name_snapshot',
    item.value->>'category_name_snapshot',
    (item.value->>'weight_kg_snapshot')::numeric,
    item.value->>'payment_term_snapshot',
    (item.value->>'table_unit_price')::numeric,
    (item.value->>'quantity')::integer,
    (item.value->>'line_discount_percentage')::numeric,
    (item.value->>'anticipated_discount_percentage')::numeric,
    (item.value->>'total_discount_percentage')::numeric,
    (item.value->>'final_unit_price')::numeric,
    (item.value->>'economy_per_unit')::numeric,
    (item.value->>'freight_per_unit')::numeric,
    (item.value->>'handling_per_unit')::numeric,
    (item.value->>'product_subtotal')::numeric,
    (item.value->>'freight_subtotal')::numeric,
    (item.value->>'handling_subtotal')::numeric,
    (item.value->>'total')::numeric
  from jsonb_array_elements(p_items) with ordinality as item(value, ordinality);

  return query select p_quote_id, v_quote_number;
end;
$$;

revoke all on function public.update_quote(uuid, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.update_quote(uuid, jsonb, jsonb) to authenticated;

commit;
