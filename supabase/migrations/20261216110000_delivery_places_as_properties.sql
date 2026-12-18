begin;

-- Cada local de entrega com nome, do cadastro do cliente, vale também como propriedade nas visitas,
-- sem cadastrar duas vezes. Mesma regra de src/demo/store/properties.ts.
alter table public.customer_properties add column delivery_address_id text;

comment on column public.customer_properties.delivery_address_id is
  'Id do endereço de entrega (customers.delivery_addresses) que gerou a propriedade; vazio quando foi cadastrada só para visitas.';

create unique index customer_properties_delivery_address_unique
  on public.customer_properties(customer_id, delivery_address_id)
  where delivery_address_id is not null;

create function public.sync_customer_properties(p_customer uuid, p_deliveries jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item record;
  v_kept text[] := '{}';
begin
  for v_item in
    select coalesce(nullif(btrim(value ->> 'id'), ''), ordinality::text) as id,
           left(btrim(value ->> 'name'), 120) as name,
           nullif(btrim(value ->> 'city'), '') as city,
           substring(upper(btrim(value ->> 'state')) from '^[A-Z]{2}$') as state
    from jsonb_array_elements(coalesce(p_deliveries, '[]'::jsonb)) with ordinality
    where btrim(coalesce(value ->> 'name', '')) <> ''
  loop
    v_kept := v_kept || v_item.id;

    update public.customer_properties
    set name = v_item.name, city = v_item.city, state = v_item.state, active = true
    where customer_id = p_customer and delivery_address_id = v_item.id;
    continue when found;

    -- A propriedade já cadastrada com o mesmo nome é aproveitada: as visitas dela continuam ligadas.
    update public.customer_properties
    set delivery_address_id = v_item.id, name = v_item.name, city = v_item.city, state = v_item.state
    where id = (
      select id from public.customer_properties
      where customer_id = p_customer and active and delivery_address_id is null and lower(btrim(name)) = lower(v_item.name)
      order by created_at limit 1
    );
    continue when found;

    insert into public.customer_properties (customer_id, delivery_address_id, name, city, state)
    values (p_customer, v_item.id, v_item.name, v_item.city, v_item.state);
  end loop;

  -- A entrega retirada do cadastro sai das listas; as visitas já feitas nela continuam no histórico.
  update public.customer_properties
  set active = false
  where customer_id = p_customer and active and delivery_address_id is not null and delivery_address_id <> all (v_kept);
end;
$$;

create function public.customers_sync_properties()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.sync_customer_properties(new.id, new.delivery_addresses);
  return null;
end;
$$;

revoke all on function public.sync_customer_properties(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.customers_sync_properties() from public, anon, authenticated;

create trigger customers_sync_properties
  after insert or update of delivery_addresses on public.customers
  for each row execute function public.customers_sync_properties();

-- Clientes que já têm local de entrega.
select public.sync_customer_properties(id, delivery_addresses)
from public.customers
where jsonb_array_length(delivery_addresses) > 0;

commit;
