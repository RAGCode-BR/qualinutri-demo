begin;

-- Aba "Referências" do cadastro de clientes: comerciais, pessoais e bancárias.
alter table public.customers
  add column customer_references jsonb not null default '{}'::jsonb
    constraint customers_customer_references_check check (jsonb_typeof(customer_references) = 'object');

comment on column public.customers.customer_references is 'Referências {commercial: [], personal: [], bank: []}; os campos ficam em src/domain/customers/references.ts. Valores em reais são números. Não incluir em listas.';

commit;
