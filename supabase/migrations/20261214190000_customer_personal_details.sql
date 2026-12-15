begin;

-- Aba "Pessoa física" do cadastro de clientes: dados pessoais, trabalho, renda,
-- moradia e cônjuge. Tudo opcional; as regras ficam em src/domain/customers/personal.ts.
alter table public.customers
  add column personal_details jsonb
    constraint customers_personal_details_check check (jsonb_typeof(personal_details) = 'object');

comment on column public.customers.personal_details is 'Pessoa física: naturalidade, estado civil, filiação, trabalho, renda, moradia, patrimônio e cônjuge (campos spouse_*). Valores em reais são números. Dado pessoal: não incluir em listas.';

commit;
