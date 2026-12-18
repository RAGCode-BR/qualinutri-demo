begin;

-- Só compra quem tem inscrição estadual (IE) ativa, sem exceção (nem isento, nem administrador).
-- Não há consulta automática ao SINTEGRA: quem conferiu informa a situação, com data e autor.
-- Mesma regra de src/domain/customers/stateRegistration.ts.

-- ---------- Situação de cada IE do cliente ----------
create table public.customer_state_registrations (
  customer_id uuid not null references public.customers(id) on delete cascade,
  -- Só números, para a pontuação não criar duas linhas da mesma inscrição.
  registration text not null check (registration ~ '^[0-9]+$'),
  status text not null check (status in ('ativa', 'suspensa', 'baixada')),
  checked_at timestamptz not null default now(),
  checked_by uuid references auth.users(id) on delete set null,
  primary key (customer_id, registration)
);
create index customer_state_registrations_checked_by_idx on public.customer_state_registrations(checked_by);
comment on table public.customer_state_registrations is 'Situação da IE conferida no SINTEGRA por uma pessoa. Sem linha: ainda não conferida.';

alter table public.customer_state_registrations enable row level security;
create policy customer_state_registrations_select on public.customer_state_registrations for select to authenticated
  using ((select public.can_manage_sales()));
revoke all on table public.customer_state_registrations from anon, authenticated;
grant select on table public.customer_state_registrations to authenticated;

create function public.set_state_registration_status(p_customer uuid, p_registration text, p_status text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_registration text := regexp_replace(coalesce(p_registration, ''), '[^0-9]', '', 'g');
begin
  if not public.can_manage_sales() then
    raise exception 'Seu perfil não pode alterar clientes.' using errcode = '42501';
  end if;
  if p_status is null or p_status not in ('ativa', 'suspensa', 'baixada') then
    raise exception 'Situação da inscrição estadual inválida.' using errcode = '22023';
  end if;
  if v_registration = '' or not exists (
    select 1 from public.customers c
    where c.id = p_customer and (
      regexp_replace(coalesce(c.state_registration, ''), '[^0-9]', '', 'g') = v_registration
      or exists (
        select 1 from jsonb_array_elements(c.delivery_addresses) item
        where regexp_replace(coalesce(item ->> 'state_registration', ''), '[^0-9]', '', 'g') = v_registration
      )
    )
  ) then
    raise exception 'Esta inscrição estadual não é mais deste cliente. Abra o cadastro e confira.' using errcode = '22023';
  end if;
  insert into public.customer_state_registrations (customer_id, registration, status, checked_at, checked_by)
  values (p_customer, v_registration, p_status, now(), auth.uid())
  on conflict (customer_id, registration)
  do update set status = excluded.status, checked_at = excluded.checked_at, checked_by = excluded.checked_by;
end;
$$;
revoke all on function public.set_state_registration_status(uuid, text, text) from public, anon, authenticated;
grant execute on function public.set_state_registration_status(uuid, text, text) to authenticated;

-- ---------- Local de entrega e IE da venda ----------
alter table public.quotes
  add column delivery_place jsonb
    constraint quotes_delivery_place_check check (jsonb_typeof(delivery_place) = 'object'),
  add column state_registration_snapshot text;
comment on column public.quotes.delivery_place is 'Local escolhido na venda: cópia do endereço, com id ("main" é o principal). Vazio: o padrão do cadastro.';
comment on column public.quotes.state_registration_snapshot is 'IE que vai na nota, gravada ao confirmar a venda.';

create function public.require_active_state_registration()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_customer public.customers%rowtype;
  v_main text;
  v_place jsonb;
  v_registration text;
  v_status text;
begin
  if new.status <> 'approved' then return new; end if;
  if tg_op = 'UPDATE' and old.status = 'approved' then return new; end if;

  select * into v_customer from public.customers where id = new.customer_id;
  if not found then
    raise exception 'Venda bloqueada. Escolha um cliente com inscrição estadual ativa.' using errcode = '22023';
  end if;
  v_main := nullif(btrim(v_customer.state_registration), '');

  if new.delivery_place ->> 'id' = 'main' then
    v_registration := v_main;
  else
    -- O local escolhido; sem escolha, o padrão do cadastro.
    select value into v_place
    from jsonb_array_elements(v_customer.delivery_addresses) with ordinality
    where new.delivery_place is null
      or coalesce(nullif(btrim(value ->> 'id'), ''), ordinality::text) = new.delivery_place ->> 'id'
    order by coalesce((value ->> 'is_default')::boolean, false) desc, ordinality
    limit 1;
    if v_place is null and new.delivery_place is not null then
      raise exception 'Venda bloqueada. O local de entrega desta venda saiu do cadastro do cliente. Escolha outro.' using errcode = '22023';
    end if;
    v_registration := coalesce(nullif(btrim(v_place ->> 'state_registration'), ''), v_main);
    new.delivery_place := coalesce(new.delivery_place, v_place - 'state_registration' - 'is_default', coalesce(v_customer.address, '{}'::jsonb) || '{"id": "main"}'::jsonb);
  end if;

  if v_registration is null then
    raise exception 'Venda bloqueada. Cliente sem inscrição estadual: só vendemos com IE ativa.' using errcode = '22023';
  end if;
  select status into v_status from public.customer_state_registrations
  where customer_id = v_customer.id and registration = regexp_replace(v_registration, '[^0-9]', '', 'g');
  if v_status is null then
    raise exception 'Venda bloqueada. A situação da IE % ainda não foi conferida no SINTEGRA.', v_registration using errcode = '22023';
  elsif v_status <> 'ativa' then
    raise exception 'Venda bloqueada. A IE % está % no SINTEGRA.', v_registration, v_status using errcode = '22023';
  end if;
  new.state_registration_snapshot := v_registration;
  return new;
end;
$$;
revoke all on function public.require_active_state_registration() from public, anon, authenticated;

create trigger quotes_require_active_registration before insert or update of status on public.quotes
  for each row execute function public.require_active_state_registration();

-- ---------- create_quote e update_quote passam a gravar o local (mesma lógica de antes) ----------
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
    discount_authorization_id,
    delivery_place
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
    nullif(p_quote->>'discount_authorization_id', '')::uuid,
    case when jsonb_typeof(p_quote->'delivery_place') = 'object' then p_quote->'delivery_place' end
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
    discount_authorization_id = nullif(p_quote->>'discount_authorization_id', '')::uuid,
    delivery_place = case when jsonb_typeof(p_quote->'delivery_place') = 'object' then p_quote->'delivery_place' end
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
