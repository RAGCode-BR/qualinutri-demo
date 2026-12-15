-- Pasta do cliente: fotografia, cartão de assinatura, documentos e PDF (aba "Imagens").
-- O arquivo fica no armazenamento privado "customer-files"; aqui ficam a divisão, a descrição e o autor.
begin;

create table public.customer_files (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers(id) on delete restrict,
  kind text not null check (kind in ('photo', 'signature', 'document', 'pdf')),
  name text not null check (char_length(btrim(name)) between 1 and 255),
  description text check (char_length(description) <= 200),
  mime_type text not null,
  size_bytes bigint not null check (size_bytes between 1 and 20971520),
  -- Sempre <cliente>/<arquivo>: as regras do armazenamento conferem o cliente por este caminho.
  storage_path text not null generated always as (customer_id::text || '/' || id::text) stored unique,
  added_at timestamptz not null default now(),
  added_by uuid references auth.users(id) on delete set null,
  added_by_name text not null default 'Sem autor',
  check ((kind = 'pdf') = (mime_type = 'application/pdf')),
  check (kind not in ('photo', 'signature') or mime_type in ('image/jpeg', 'image/png', 'image/webp'))
);

create index customer_files_customer_id_idx on public.customer_files(customer_id, added_at);
create index customer_files_added_by_idx on public.customer_files(added_by);

comment on table public.customer_files is 'Arquivos da pasta do cliente. Regras em src/domain/customers/files.ts.';
comment on column public.customer_files.storage_path is 'Caminho no armazenamento privado customer-files.';

-- Autor e data vêm do servidor, nunca da tela.
create or replace function public.customer_files_stamp_author()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.added_at := now();
  new.added_by := auth.uid();
  new.added_by_name := coalesce((select nullif(btrim(profile.display_name), '') from public.profiles as profile where profile.id = auth.uid()), 'Sem autor');
  return new;
end;
$$;
revoke all on function public.customer_files_stamp_author() from public, anon, authenticated;

create trigger customer_files_stamp_author before insert on public.customer_files
  for each row execute function public.customer_files_stamp_author();

alter table public.customer_files enable row level security;

create policy customer_files_sales_select on public.customer_files for select to authenticated
  using ((select public.can_manage_sales()));
create policy customer_files_sales_insert on public.customer_files for insert to authenticated
  with check ((select public.can_manage_sales()));
create policy customer_files_sales_update on public.customer_files for update to authenticated
  using ((select public.can_manage_sales()))
  with check ((select public.can_manage_sales()));
create policy customer_files_admin_delete on public.customer_files for delete to authenticated
  using ((select public.is_admin()));

revoke all on table public.customer_files from anon, authenticated;
grant select, insert, delete on table public.customer_files to authenticated;
-- Depois de guardado, só a descrição muda.
grant update (description) on table public.customer_files to authenticated;

-- 20 MB por arquivo. Áudios são os do WhatsApp, anexados pela página de Crédito.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('customer-files', 'customer-files', false, 20971520, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf', 'audio/*'])
on conflict (id) do update
  set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- O registro é criado antes do envio: só entra arquivo que já tem dono. Não há regra de troca (update).
create policy customer_files_storage_select on storage.objects for select to authenticated
  using (bucket_id = 'customer-files' and (select public.can_manage_sales()));
create policy customer_files_storage_insert on storage.objects for insert to authenticated
  with check (
    bucket_id = 'customer-files'
    and (select public.can_manage_sales())
    and exists (select 1 from public.customer_files as file where file.storage_path = objects.name)
  );
create policy customer_files_storage_delete on storage.objects for delete to authenticated
  using (bucket_id = 'customer-files' and (select public.is_admin()));

commit;
