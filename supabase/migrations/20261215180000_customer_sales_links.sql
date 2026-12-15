begin;

-- Aba "Tabelas" do cadastro de clientes: vendedor fixo, segundo vendedor e o
-- que a venda já traz pronto.
alter table public.customers
  add column seller_id uuid references public.profiles(id) on delete set null,
  add column second_seller_id uuid references public.profiles(id) on delete set null,
  add column sales_defaults jsonb
    constraint customers_sales_defaults_check check (jsonb_typeof(sales_defaults) = 'object'),
  add constraint customers_sellers_check check (second_seller_id is distinct from seller_id or seller_id is null);

create index customers_seller_idx on public.customers(seller_id);
create index customers_second_seller_idx on public.customers(second_seller_id);

comment on column public.customers.seller_id is 'Vendedor fixo: as vendas deste cliente saem no nome dele.';
comment on column public.customers.sales_defaults is 'Condição de pagamento, portador, centro de custos, transportadora, veterinário, pasta de visita e tabela de preço. Campos em src/domain/customers/salesLinks.ts.';

alter table public.quotes
  add column seller_id uuid references public.profiles(id) on delete set null,
  add column second_seller_id uuid references public.profiles(id) on delete set null;

create index quotes_seller_idx on public.quotes(seller_id);
create index quotes_second_seller_idx on public.quotes(second_seller_id);

comment on column public.quotes.seller_id is 'Vendedor fixo do cliente quando a venda foi feita; nulo, a venda é de quem a criou (created_by).';

-- O vendedor vem sempre do cadastro do cliente, nunca da tela. Trocar o vendedor
-- do cliente não muda as vendas já feitas.
create or replace function public.quotes_set_sellers()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.customer_id is not distinct from old.customer_id then
    -- Nulo só quando o usuário do vendedor é excluído.
    new.seller_id := case when new.seller_id is null then null else old.seller_id end;
    new.second_seller_id := case when new.second_seller_id is null then null else old.second_seller_id end;
    return new;
  end if;
  new.seller_id := (
    select profile.id from public.customers as customer join public.profiles as profile on profile.id = customer.seller_id
    where customer.id = new.customer_id and profile.active);
  new.second_seller_id := (
    select profile.id from public.customers as customer join public.profiles as profile on profile.id = customer.second_seller_id
    where customer.id = new.customer_id and profile.active);
  return new;
end;
$$;
revoke all on function public.quotes_set_sellers() from public, anon, authenticated;

create trigger quotes_set_sellers before insert or update on public.quotes
  for each row execute function public.quotes_set_sellers();

-- O nome na venda e o relatório passam a usar o vendedor fixo.
create or replace function public.quote_seller_name(p_quote_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_name text;
begin
  if not public.can_manage_sales() then
    raise exception 'Acesso não permitido.' using errcode = '42501';
  end if;

  select coalesce(nullif(btrim(profile.display_name), ''), profile.login)
  into v_name
  from public.quotes as quote
  join public.profiles as profile on profile.id = coalesce(quote.seller_id, quote.created_by)
  where quote.id = p_quote_id;

  return v_name;
end;
$$;

create or replace function public.sales_report_data(
  p_from date,
  p_to date,
  p_seller_id uuid,
  p_include_sellers boolean
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
begin
  with sold as (
    select q.id, q.customer_id, q.customer_name_snapshot, coalesce(q.seller_id, q.created_by) as seller_id, q.product_subtotal
    from public.quotes as q
    where q.status = 'approved'
      and q.approved_at >= (p_from::timestamp at time zone 'America/Cuiaba')
      and q.approved_at < ((p_to + 1)::timestamp at time zone 'America/Cuiaba')
      and (p_seller_id is null or coalesce(q.seller_id, q.created_by) = p_seller_id)
  ),
  sold_items as (
    select
      i.quote_id,
      i.product_name_snapshot as product_name,
      coalesce(nullif(btrim(i.category_name_snapshot), ''), 'Sem categoria') as category_name,
      i.quantity,
      i.product_subtotal
    from public.quote_items as i
    join sold on sold.id = i.quote_id
  ),
  customers as (
    select
      coalesce(nullif(btrim(customer_name_snapshot), ''), 'Sem cliente vinculado') as name,
      sum(product_subtotal) as revenue,
      count(*) as orders
    from sold
    group by customer_id, 1
    order by revenue desc
    limit 10
  ),
  products as (
    select product_name as name, sum(product_subtotal) as revenue, sum(quantity) as bags, count(distinct quote_id) as orders
    from sold_items
    group by product_name
    order by revenue desc
    limit 10
  ),
  categories as (
    select category_name as name, sum(product_subtotal) as revenue, sum(quantity) as bags, count(distinct quote_id) as orders
    from sold_items
    group by category_name
    order by revenue desc
    limit 10
  ),
  sellers as (
    select
      coalesce(nullif(btrim(p.display_name), ''), p.login, 'Usuário removido') as name,
      sum(sold.product_subtotal) as revenue,
      count(*) as orders
    from sold
    left join public.profiles as p on p.id = sold.seller_id
    group by sold.seller_id, 1
    order by revenue desc
    limit 10
  )
  select jsonb_build_object(
    'scope', case when p_seller_id is null then 'all' else 'own' end,
    'totals', (
      select jsonb_build_object(
        'revenue', coalesce(sum(product_subtotal), 0),
        'orders', count(*),
        'bags', coalesce((select sum(quantity) from sold_items), 0)
      ) from sold
    ),
    'customers', coalesce((select jsonb_agg(to_jsonb(c) order by c.revenue desc) from customers as c), '[]'::jsonb),
    'products', coalesce((select jsonb_agg(to_jsonb(pr) order by pr.revenue desc) from products as pr), '[]'::jsonb),
    'categories', coalesce((select jsonb_agg(to_jsonb(ca) order by ca.revenue desc) from categories as ca), '[]'::jsonb),
    'sellers', case when not p_include_sellers then null
      else coalesce((select jsonb_agg(to_jsonb(s) order by s.revenue desc) from sellers as s), '[]'::jsonb) end
  ) into v_result;

  return v_result;
end;
$$;

commit;
