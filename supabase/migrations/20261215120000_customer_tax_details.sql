begin;

-- Aba "Tributação" do cadastro de clientes.
alter table public.customers
  add column tax_details jsonb
    constraint customers_tax_details_check check (jsonb_typeof(tax_details) = 'object');

comment on column public.customers.tax_details is 'Tributação: CNAE, MVA, carga média, e-mail fiscal, Suframa, inscrição municipal, desoneração do ICMS, Simples, ISS, RNTRC, CFPS e ente público. Campos e códigos em src/domain/customers/tax.ts.';

commit;
