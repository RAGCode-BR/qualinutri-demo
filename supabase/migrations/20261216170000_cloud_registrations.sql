begin;

-- Cadastro na nuvem, usado por vários aparelhos. Cada aparelho envia uma vez o que guardava no
-- navegador (import_device_*), sem duplicar clientes e sem apagar o que já está no banco.

-- ---------- Primeiro usuário ----------
-- Só vira administrador a conta criada já confirmada pela equipe. Um cadastro público chega sem confirmação.
create or replace function public.handle_new_user_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  is_first_profile boolean;
  requested_login text;
begin
  requested_login := lower(nullif(trim(new.raw_user_meta_data->>'login'), ''));
  if requested_login is null
    or requested_login !~ '^[a-z0-9][a-z0-9._-]{2,31}$'
    or lower(coalesce(new.email, '')) <> requested_login || '@login.qualinutri.invalid'
  then
    raise exception 'Login inválido.' using errcode = '23514';
  end if;

  perform pg_advisory_xact_lock(hashtext('qualinutri-first-profile'));
  is_first_profile := new.email_confirmed_at is not null
    and not exists (select 1 from public.profiles where role = 'administrador' and active);

  insert into public.profiles (id, email, login, display_name, role, active)
  values (
    new.id,
    coalesce(new.email, ''),
    requested_login,
    nullif(new.raw_user_meta_data->>'display_name', ''),
    case when is_first_profile then 'administrador' else 'consulta' end,
    is_first_profile
  );
  return new;
end;
$$;
revoke all on function public.handle_new_user_profile() from public, anon, authenticated;

-- ---------- O que mudou desde a última consulta de cada aparelho ----------
-- updated_at não serve: o cadastro enviado por um aparelho mantém a data original.
create function public.stamp_changed_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.changed_at := clock_timestamp();
  return new;
end;
$$;
revoke all on function public.stamp_changed_at() from public, anon, authenticated;

do $$
declare
  v_table text;
begin
  foreach v_table in array array['customers', 'customer_properties', 'customer_credit', 'customer_state_registrations'] loop
    execute format('alter table public.%I add column changed_at timestamptz not null default clock_timestamp()', v_table);
    execute format('create index %I on public.%I(changed_at)', v_table || '_changed_at_idx', v_table);
    execute format('create trigger %I before insert or update on public.%I for each row execute function public.stamp_changed_at()', v_table || '_stamp_changed_at', v_table);
  end loop;
end;
$$;

-- ---------- Nome de quem conferiu a IE ----------
alter table public.customer_state_registrations add column checked_by_name text;

create function public.state_registrations_stamp_name()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if public.importing_device() then return new; end if;
  new.checked_by_name := (select coalesce(nullif(btrim(profile.display_name), ''), profile.login) from public.profiles as profile where profile.id = new.checked_by);
  return new;
end;
$$;

-- ---------- Envio de um aparelho: as regras de autor, data e código ficam com o que veio dele ----------
-- A marca só existe dentro das funções import_device_*; a API não permite ligá-la.
create function public.importing_device()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(current_setting('qualinutri.importing_device', true), '') = 'on'
$$;
revoke all on function public.importing_device() from public, anon;
grant execute on function public.importing_device() to authenticated;
revoke all on function public.state_registrations_stamp_name() from public, anon, authenticated;

create trigger customer_state_registrations_stamp_name before insert or update on public.customer_state_registrations
  for each row when (not public.importing_device()) execute function public.state_registrations_stamp_name();

drop trigger customers_set_updated_at on public.customers;
create trigger customers_set_updated_at before update on public.customers
  for each row when (not public.importing_device()) execute function public.set_updated_at();
drop trigger customers_set_updated_by on public.customers;
create trigger customers_set_updated_by before update on public.customers
  for each row when (not public.importing_device()) execute function public.set_updated_by();
drop trigger customers_log_note on public.customers;
create trigger customers_log_note before insert or update on public.customers
  for each row when (not public.importing_device()) execute function public.customers_log_note();
drop trigger customers_protect_legacy_fields on public.customers;
create trigger customers_protect_legacy_fields before insert or update on public.customers
  for each row when (not public.importing_device()) execute function public.protect_legacy_customer_fields();
drop trigger customers_assign_code on public.customers;
create trigger customers_assign_code before insert or update on public.customers
  for each row when (not public.importing_device()) execute function public.customers_assign_code();

drop trigger customer_credit_set_updated_at on public.customer_credit;
create trigger customer_credit_set_updated_at before update on public.customer_credit
  for each row when (not public.importing_device()) execute function public.set_updated_at();
drop trigger customer_credit_set_updated_by on public.customer_credit;
create trigger customer_credit_set_updated_by before update on public.customer_credit
  for each row when (not public.importing_device()) execute function public.set_updated_by();
drop trigger customer_credit_log_limit on public.customer_credit;
create trigger customer_credit_log_limit before insert or update on public.customer_credit
  for each row when (not public.importing_device()) execute function public.customer_credit_log_limit();

drop trigger customer_files_stamp_author on public.customer_files;
create trigger customer_files_stamp_author before insert on public.customer_files
  for each row when (not public.importing_device()) execute function public.customer_files_stamp_author();

-- ---------- De onde veio cada cliente ----------
create table public.customer_sources (
  -- Id que o cliente tinha no aparelho: "tga:<empresa>:<código>" ou o uuid criado nele.
  source_id text primary key check (char_length(source_id) between 1 and 200),
  customer_id uuid not null references public.customers(id) on delete cascade,
  -- Versão que não ficou valendo, quando dois lados tinham sido editados com valores diferentes.
  kept_aside jsonb,
  imported_by uuid default auth.uid() references auth.users(id) on delete set null,
  imported_at timestamptz not null default now()
);
create index customer_sources_customer_id_idx on public.customer_sources(customer_id);
create index customer_sources_imported_by_idx on public.customer_sources(imported_by);
comment on table public.customer_sources is 'Liga o id do cliente em cada aparelho ao cliente do banco; repetir o envio não duplica.';
comment on column public.customer_sources.kept_aside is 'Cadastro preterido quando o mesmo cliente foi editado em dois aparelhos, para conferência.';
alter table public.customer_sources enable row level security;
create policy customer_sources_admin_select on public.customer_sources for select to authenticated
  using ((select public.is_admin()));
revoke all on table public.customer_sources from anon, authenticated;
grant select on table public.customer_sources to authenticated;

create function public.json_blank(p_value jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_value is null or p_value in ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)
$$;
revoke all on function public.json_blank(jsonb) from public, anon, authenticated;

-- Um cliente do aparelho. Devolve o id no banco; erros sobem para import_device_customers.
create function public.import_device_customer(p_source text, p_row jsonb, p_edited boolean, out customer_id uuid, out created boolean)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_new public.customers%rowtype;
  v_saved public.customers%rowtype;
  v_id uuid;
  v_old jsonb;
  v_incoming jsonb;
  v_changes jsonb := '{}'::jsonb;
  v_lost jsonb := '{}'::jsonb;
  v_saved_edited boolean;
  v_newer boolean;
  v_key text;
  v_columns text;
  v_notes jsonb;
begin
  -- Os autores do aparelho são usuários locais, sem conta aqui.
  v_new := jsonb_populate_record(null::public.customers, p_row - array['id', 'changed_at', 'note_entry', 'created_by', 'updated_by']);
  if nullif(btrim(v_new.legal_name), '') is null then
    raise exception 'Cliente sem nome.' using errcode = '22023';
  end if;
  v_new.legacy_code := nullif(btrim(v_new.legacy_code), '');
  -- Documento antigo fora do padrão vira texto do cadastro antigo, sem impedir o envio.
  begin
    v_new.document := public.normalize_customer_document(v_new.document);
  exception when sqlstate '22023' then
    v_new.legacy_details := coalesce(v_new.legacy_details, '{}'::jsonb) || jsonb_build_object('document_raw', v_new.document);
    v_new.document := null;
  end;
  v_new.kind := coalesce(v_new.kind, 'cliente');
  -- Contribuinte sem inscrição entra como indicador a informar: a venda continua travada até a IE ser conferida.
  if v_new.ie_indicator = 'contribuinte' and nullif(btrim(v_new.state_registration), '') is null then v_new.ie_indicator := null; end if;
  v_new.contacts := coalesce(v_new.contacts, '[]'::jsonb);
  v_new.delivery_addresses := coalesce(v_new.delivery_addresses, '[]'::jsonb);
  v_new.customer_references := coalesce(v_new.customer_references, '{}'::jsonb);
  v_new.reminder_always := coalesce(v_new.reminder_always, true);
  v_new.reminder_on_boleto := coalesce(v_new.reminder_on_boleto, false);
  v_new.active := coalesce(v_new.active, true);
  v_new.created_at := coalesce(v_new.created_at, now());
  v_new.updated_at := least(coalesce(v_new.updated_at, v_new.created_at), now());
  v_new.registered_on := coalesce(v_new.registered_on, v_new.created_at::date);
  -- O autor guardado no aparelho é um usuário local: fica o nome, sem o id.
  select coalesce(jsonb_agg(case when jsonb_typeof(value) = 'object' then value || '{"author_id": null}'::jsonb else value end order by ordinality), '[]'::jsonb)
  into v_new.notes_history
  from jsonb_array_elements(case when jsonb_typeof(v_new.notes_history) = 'array' then v_new.notes_history else '[]'::jsonb end) with ordinality;
  -- O vendedor do aparelho só vale se existir aqui e se quem envia puder escolhê-lo.
  if not public.is_admin() or not exists (select 1 from public.profiles where id = v_new.seller_id) then v_new.seller_id := null; end if;
  if not public.is_admin() or v_new.second_seller_id = v_new.seller_id or not exists (select 1 from public.profiles where id = v_new.second_seller_id) then v_new.second_seller_id := null; end if;

  select customer_id into v_id from public.customer_sources where source_id = p_source;
  if v_id is null and v_new.legacy_code is not null then
    -- Mesmo código do sistema antigo, enviado por outro aparelho ou já importado.
    select id into v_id from public.customers
    where legacy_code = v_new.legacy_code
      and coalesce(legacy_details ->> 'company', v_new.legacy_details ->> 'company', '') = coalesce(v_new.legacy_details ->> 'company', legacy_details ->> 'company', '');
  elsif v_id is null and v_new.document is not null and v_new.active then
    select id into v_id from public.customers
    where active and document = v_new.document
    order by (lower(btrim(legal_name)) = lower(btrim(v_new.legal_name))) desc, created_at, id
    limit 1;
  end if;

  if v_id is null then
    v_new.id := case when p_source ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then p_source::uuid else gen_random_uuid() end;
    if exists (select 1 from public.customers where id = v_new.id) then v_new.id := gen_random_uuid(); end if;
    if v_new.legacy_code is not null and exists (select 1 from public.customers where legacy_code = v_new.legacy_code) then
      -- Outra empresa do sistema antigo usou o mesmo código.
      v_new.legacy_code := coalesce(v_new.legacy_details ->> 'company', '') || ':' || v_new.legacy_code;
    end if;
    v_new.code := coalesce(v_new.legacy_code, nullif(btrim(v_new.code), ''));
    perform pg_advisory_xact_lock(hashtext('public.customers.code'));
    if v_new.code is null or exists (select 1 from public.customers where code = v_new.code) then
      select 'C' || lpad((coalesce(max(substr(existing.code, 2)::bigint), 0) + 1)::text, 5, '0') into v_new.code
      from public.customers as existing where existing.code ~ '^C[0-9]{1,15}$';
    end if;
    v_new.created_by := auth.uid();
    v_new.updated_by := case when p_edited then auth.uid() end;
    v_new.changed_at := clock_timestamp();
    insert into public.customers select (v_new).*;
    insert into public.customer_sources (source_id, customer_id) values (p_source, v_new.id)
    on conflict (source_id) do update set customer_id = excluded.customer_id, imported_at = now(), imported_by = auth.uid();
    customer_id := v_new.id;
    created := true;
    return;
  end if;

  select * into v_saved from public.customers where id = v_id for update;
  -- Importado e nunca mexido: qualquer edição feita em outro lugar vale mais.
  v_saved_edited := v_saved.updated_by is not null;
  v_newer := p_edited and (not v_saved_edited or v_new.updated_at > v_saved.updated_at);
  v_old := to_jsonb(v_saved);
  v_incoming := to_jsonb(v_new) - array['id', 'code', 'legacy_code', 'legacy_details', 'created_at', 'created_by', 'updated_at', 'updated_by', 'changed_at',
    'registered_on', 'note_entry', 'notes_history'];
  if public.json_blank(v_incoming -> 'seller_id') or not public.is_admin() then v_incoming := v_incoming - array['seller_id', 'second_seller_id']; end if;

  for v_key in select jsonb_object_keys(v_incoming) loop
    continue when public.json_blank(v_incoming -> v_key) or v_incoming -> v_key = v_old -> v_key;
    if public.json_blank(v_old -> v_key) then
      v_changes := v_changes || jsonb_build_object(v_key, v_incoming -> v_key);
    else
      -- Os dois lados têm valor: fica o mais recente, e o outro é guardado quando também foi digitado por alguém.
      if v_newer then v_changes := v_changes || jsonb_build_object(v_key, v_incoming -> v_key); end if;
      if p_edited and v_saved_edited then
        v_lost := v_lost || jsonb_build_object(v_key, case when v_newer then v_old -> v_key else v_incoming -> v_key end);
      end if;
    end if;
  end loop;

  select coalesce(jsonb_agg(note order by note ->> 'at'), '[]'::jsonb) into v_notes
  from (
    select note from jsonb_array_elements(v_saved.notes_history) as saved(note)
    union all
    select note from jsonb_array_elements(v_new.notes_history) as incoming(note)
    where not exists (select 1 from jsonb_array_elements(v_saved.notes_history) as saved(item) where saved.item ->> 'id' = incoming.note ->> 'id')
  ) as notes;
  if v_notes <> v_saved.notes_history then v_changes := v_changes || jsonb_build_object('notes_history', v_notes); end if;
  if v_saved.legacy_details is null and v_new.legacy_details is not null then
    v_changes := v_changes || jsonb_build_object('legacy_details', v_new.legacy_details);
  end if;

  if v_changes <> '{}'::jsonb then
    if v_newer then
      v_changes := v_changes || jsonb_build_object('updated_at', greatest(v_new.updated_at, v_saved.updated_at), 'updated_by', auth.uid());
    end if;
    select string_agg(format('%I', key), ', ') into v_columns from jsonb_object_keys(v_changes) as key;
    execute format('update public.customers set (%1$s) = (select %1$s from jsonb_populate_record(null::public.customers, $1)) where id = $2', v_columns)
    using v_changes || '{"id": null}'::jsonb, v_id;
  end if;
  insert into public.customer_sources (source_id, customer_id, kept_aside) values (p_source, v_id, nullif(v_lost, '{}'::jsonb))
  on conflict (source_id) do update
    set customer_id = excluded.customer_id, kept_aside = coalesce(excluded.kept_aside, customer_sources.kept_aside), imported_at = now(), imported_by = auth.uid();
  customer_id := v_id;
  created := false;
end;
$$;
revoke all on function public.import_device_customer(text, jsonb, boolean) from public, anon, authenticated;

-- Lote de clientes: [{source_id, edited, row, properties, registrations}]. Um cadastro com erro não impede os outros.
create function public.import_device_customers(p_customers jsonb)
returns table (source_id text, customer_id uuid, code text, created boolean, kept_aside boolean, problem text)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_item jsonb;
  v_source text;
  v_id uuid;
  v_created boolean;
begin
  if not public.can_manage_sales() then
    raise exception 'Seu perfil não pode enviar clientes.' using errcode = '42501';
  end if;
  if jsonb_typeof(p_customers) is distinct from 'array' or jsonb_array_length(p_customers) > 200 then
    raise exception 'Envie até 200 clientes por vez.' using errcode = '22023';
  end if;
  perform set_config('qualinutri.importing_device', 'on', true);
  for v_item in select value from jsonb_array_elements(p_customers) loop
    v_source := v_item ->> 'source_id';
    begin
      select sent.customer_id, sent.created into v_id, v_created
      from public.import_device_customer(v_source, v_item -> 'row', coalesce((v_item ->> 'edited')::boolean, false)) as sent;

      -- Propriedades cadastradas só para visitas; as de entrega nascem do próprio cadastro.
      insert into public.customer_properties (customer_id, name, city, state, notes, active)
      select v_id, left(btrim(item ->> 'name'), 120), nullif(btrim(item ->> 'city'), ''), substring(upper(btrim(item ->> 'state')) from '^[A-Z]{2}$'),
        nullif(btrim(item ->> 'notes'), ''), coalesce((item ->> 'active')::boolean, true)
      from jsonb_array_elements(coalesce(v_item -> 'properties', '[]'::jsonb)) as item
      where nullif(btrim(item ->> 'name'), '') is not null
        and not exists (select 1 from public.customer_properties p where p.customer_id = v_id and lower(btrim(p.name)) = lower(btrim(item ->> 'name')));

      -- Situação da IE: vale a conferência mais recente.
      insert into public.customer_state_registrations as saved (customer_id, registration, status, checked_at, checked_by, checked_by_name)
      select distinct on (registration) v_id, registration, status, checked_at, auth.uid(), checked_by_name
      from (
        select regexp_replace(coalesce(item ->> 'ie', ''), '[^0-9]', '', 'g') as registration, item ->> 'status' as status,
          least(coalesce((item ->> 'checkedAt')::timestamptz, now()), now()) as checked_at, nullif(btrim(item ->> 'checkedBy'), '') as checked_by_name
        from jsonb_array_elements(coalesce(v_item -> 'registrations', '[]'::jsonb)) as item
      ) as incoming
      where registration <> '' and status in ('ativa', 'suspensa', 'baixada')
      order by registration, checked_at desc
      on conflict (customer_id, registration) do update
        set status = excluded.status, checked_at = excluded.checked_at, checked_by = excluded.checked_by, checked_by_name = excluded.checked_by_name
        where excluded.checked_at > saved.checked_at;

      return query select v_source, v_id, c.code, v_created, s.kept_aside is not null, null::text
      from public.customers c join public.customer_sources s on s.source_id = v_source where c.id = v_id;
    exception when others then
      return query select v_source, null::uuid, null::text, false, false, sqlerrm;
    end;
  end loop;
  perform set_config('qualinutri.importing_device', '', true);
end;
$$;

-- Crédito do aparelho: [{source_id, row}]. Só administradores definem crédito.
create function public.import_device_credit(p_credit jsonb, p_policy jsonb default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item jsonb;
  v_row jsonb;
  v_terms jsonb;
  v_field text;
  v_customer uuid;
  v_count integer := 0;
begin
  if not public.is_admin() then
    raise exception 'Somente administradores podem enviar o crédito dos clientes.' using errcode = '42501';
  end if;
  perform set_config('qualinutri.importing_device', 'on', true);
  for v_item in select value from jsonb_array_elements(coalesce(p_credit, '[]'::jsonb)) loop
    select s.customer_id into v_customer from public.customer_sources s where s.source_id = v_item ->> 'source_id';
    continue when v_customer is null;
    v_row := v_item -> 'row';
    v_terms := case when jsonb_typeof(v_row -> 'terms') = 'object' then v_row -> 'terms' else '{}'::jsonb end;
    -- Avalista e cliente financeiro passam a apontar para o cliente do banco.
    foreach v_field in array array['guarantor_id', 'payer_id'] loop
      if v_terms ? v_field then
        v_terms := (v_terms - v_field) || coalesce(
          (select jsonb_build_object(v_field, s.customer_id) from public.customer_sources s where s.source_id = v_terms ->> v_field), '{}'::jsonb);
      end if;
    end loop;
    -- Uma liberação em aberto não é levada: ela valia para uma venda daquele aparelho.
    insert into public.customer_credit as saved (customer_id, terms, limit_history, created_at, updated_at, updated_by)
    values (v_customer, v_terms,
      case when jsonb_typeof(v_row -> 'limit_history') = 'array' then v_row -> 'limit_history' else '[]'::jsonb end,
      coalesce((v_row ->> 'created_at')::timestamptz, now()), least(coalesce((v_row ->> 'updated_at')::timestamptz, now()), now()), auth.uid())
    on conflict (customer_id) do update set
      terms = case when excluded.updated_at > saved.updated_at then saved.terms || excluded.terms else excluded.terms || saved.terms end,
      limit_history = (
        select coalesce(jsonb_agg(entry order by entry ->> 'at'), '[]'::jsonb)
        from (
          select entry from jsonb_array_elements(saved.limit_history) as old(entry)
          union
          select entry from jsonb_array_elements(excluded.limit_history) as new(entry)
        ) as entries
      ),
      updated_at = greatest(saved.updated_at, excluded.updated_at);
    v_count := v_count + 1;
  end loop;
  if jsonb_typeof(p_policy) = 'object' then
    update public.credit_policy set rules = p_policy where id and rules = '{}'::jsonb;
  end if;
  perform set_config('qualinutri.importing_device', '', true);
  return v_count;
end;
$$;

-- Registro de um arquivo da pasta do cliente que estava no aparelho; o arquivo sobe em seguida.
create function public.import_device_file(p_source text, p_file jsonb)
returns table (id uuid, storage_path text)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_customer uuid;
  v_id uuid := (p_file ->> 'id')::uuid;
begin
  if not public.can_manage_sales() then
    raise exception 'Seu perfil não pode enviar arquivos de clientes.' using errcode = '42501';
  end if;
  select s.customer_id into v_customer from public.customer_sources s where s.source_id = p_source;
  if v_customer is null then
    raise exception 'O cliente deste arquivo ainda não foi enviado.' using errcode = '22023';
  end if;
  perform set_config('qualinutri.importing_device', 'on', true);
  insert into public.customer_files (id, customer_id, kind, name, description, mime_type, size_bytes, added_at, added_by, added_by_name)
  values (v_id, v_customer, p_file ->> 'kind', left(btrim(p_file ->> 'name'), 255), nullif(left(btrim(p_file ->> 'description'), 200), ''),
    p_file ->> 'type', (p_file ->> 'size')::bigint, least(coalesce((p_file ->> 'addedAt')::timestamptz, now()), now()), auth.uid(),
    coalesce(nullif(btrim(p_file ->> 'addedBy'), ''), 'Sem autor'))
  on conflict (id) do nothing;
  perform set_config('qualinutri.importing_device', '', true);
  return query select f.id, f.storage_path from public.customer_files f where f.id = v_id;
end;
$$;

revoke all on function public.import_device_customers(jsonb) from public, anon, authenticated;
revoke all on function public.import_device_credit(jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.import_device_file(text, jsonb) from public, anon, authenticated;
grant execute on function public.import_device_customers(jsonb) to authenticated;
grant execute on function public.import_device_credit(jsonb, jsonb) to authenticated;
grant execute on function public.import_device_file(text, jsonb) to authenticated;

-- ---------- Equipe e crédito para quem vende ----------
-- O vendedor não lê profiles nem customer_credit: recebe só o nome dos colegas e o que trava a venda.
create function public.list_team()
returns table (id uuid, name text, role text, active boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, coalesce(nullif(btrim(p.display_name), ''), p.login), p.role, p.active
  from public.profiles p
  where (select public.can_manage_sales())
  order by p.created_at, p.id
$$;

create function public.list_customer_credit(p_since timestamptz default null)
returns setof public.customer_credit
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.can_manage_sales() then
    raise exception 'Seu perfil não pode consultar o crédito dos clientes.' using errcode = '42501';
  end if;
  if public.is_admin() then
    return query select * from public.customer_credit c where p_since is null or c.changed_at > p_since order by c.customer_id;
  else
    return query
    select (jsonb_populate_record(null::public.customer_credit, to_jsonb(c) || jsonb_build_object(
      'limit_history', '[]'::jsonb, 'limit_entry', null, 'updated_by', null,
      'terms', (select coalesce(jsonb_object_agg(key, value), '{}'::jsonb) from jsonb_each(c.terms)
        where key in ('limit', 'concept', 'block_days', 'skip_overdue', 'cash_only', 'always_released'))
    ))).*
    from public.customer_credit c
    where p_since is null or c.changed_at > p_since
    order by c.customer_id;
  end if;
end;
$$;

revoke all on function public.list_team() from public, anon, authenticated;
revoke all on function public.list_customer_credit(timestamptz) from public, anon, authenticated;
grant execute on function public.list_team() to authenticated;
grant execute on function public.list_customer_credit(timestamptz) to authenticated;

-- ---------- Cadastro do sistema antigo (clientes e fornecedores) ----------
create table public.registration_parties (
  id text primary key check (char_length(id) between 1 and 200),
  company text not null,
  code text not null,
  kind text not null check (kind in ('C', 'F', 'A')),
  name text not null check (length(btrim(name)) > 0),
  trade_name text not null default '',
  document text not null default '',
  registration text not null default '',
  street text not null default '',
  district text not null default '',
  city text not null default '',
  state text not null default '',
  postal_code text not null default '',
  phone text not null default '',
  phone_secondary text not null default '',
  email text not null default '',
  raw text not null default '',
  source_file text not null default '',
  imported_at timestamptz not null default now(),
  active boolean not null default true,
  created_by uuid default auth.uid() references auth.users(id) on delete set null
);
create index registration_parties_created_by_idx on public.registration_parties(created_by);
comment on table public.registration_parties is 'Clientes e fornecedores do sistema antigo (arquivo CFO). raw guarda a linha original completa.';

create table public.registration_imports (
  -- SHA-256 do arquivo: o mesmo arquivo não entra duas vezes.
  id text primary key check (id ~ '^[0-9a-f]{64}$'),
  file_name text not null,
  imported_at timestamptz not null default now(),
  party_count integer not null check (party_count >= 0),
  created_by uuid default auth.uid() references auth.users(id) on delete set null
);
create index registration_imports_created_by_idx on public.registration_imports(created_by);
comment on table public.registration_imports is 'Arquivos de cadastro importados; o original fica em device-archive/imports/<id>.';

alter table public.registration_parties enable row level security;
alter table public.registration_imports enable row level security;
create policy registration_parties_select on public.registration_parties for select to authenticated using ((select public.can_manage_sales()));
create policy registration_parties_insert on public.registration_parties for insert to authenticated with check ((select public.can_manage_sales()));
create policy registration_imports_select on public.registration_imports for select to authenticated using ((select public.can_manage_sales()));
create policy registration_imports_insert on public.registration_imports for insert to authenticated with check ((select public.can_manage_sales()));
revoke all on table public.registration_parties, public.registration_imports from anon, authenticated;
grant select, insert on table public.registration_parties, public.registration_imports to authenticated;

-- ---------- Cópia integral de cada aparelho ----------
-- Guarda também vendas e financeiro, que ainda não têm tabela. Quem vende envia; só administradores abrem.
insert into storage.buckets (id, name, public, file_size_limit)
values ('device-archive', 'device-archive', false, 52428800)
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit;

create policy device_archive_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'device-archive' and (select public.can_manage_sales()));
create policy device_archive_select on storage.objects for select to authenticated
  using (bucket_id = 'device-archive' and (select public.is_admin()));

commit;
