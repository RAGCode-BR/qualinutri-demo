-- Nome que sai na nota (destinatário da NF-e), quando é diferente da razão social.
-- Cada propriedade tem o seu dentro de delivery_addresses (campo invoice_name).
alter table public.customers
  add column invoice_name text,
  add constraint customers_invoice_name_length check (invoice_name is null or char_length(invoice_name) <= 60);

comment on column public.customers.invoice_name is 'Nome do destinatário na NF-e; vazio usa legal_name. Limite de 60 caracteres da NF-e.';
