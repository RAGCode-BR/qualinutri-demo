begin;

-- Aba "Endereço" do cadastro de clientes. O endereço principal continua em
-- customers.address; aqui entram o de cobrança (um só) e os de entrega (vários).
alter table public.customers
  add column billing_address jsonb
    constraint customers_billing_address_check check (jsonb_typeof(billing_address) = 'object'),
  add column delivery_addresses jsonb not null default '[]'::jsonb
    constraint customers_delivery_addresses_check check (jsonb_typeof(delivery_addresses) = 'array');

comment on column public.customers.address is 'Endereço principal: CEP, rua, número, complemento, bairro, cidade, código IBGE, UF, país e coordenadas.';
comment on column public.customers.billing_address is 'Endereço de cobrança; vazio quando é igual ao principal.';
comment on column public.customers.delivery_addresses is 'Endereços de entrega, com nome e inscrição estadual da propriedade; um deles é o padrão (is_default). Vazio: entrega no endereço principal.';

commit;
