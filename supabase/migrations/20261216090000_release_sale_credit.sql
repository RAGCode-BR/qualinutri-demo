begin;

-- A senha de liberação do administrador também libera a venda bloqueada pelo
-- crédito do cliente (limite, conceito, travas). Antes, só um administrador
-- logado liberava. A conferência da senha e a contagem de erros passam a ser
-- uma só, para desconto e para crédito.

-- ---------- Conferência da senha (interna, sem acesso pela API) ----------
create or replace function public.verify_release_password(p_admin uuid, p_password text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_failures integer;
  v_oldest timestamptz;
  v_hash text;
  v_name text;
begin
  select count(*), min(created_at) into v_failures, v_oldest
  from public.discount_authorization_failures
  where requested_by = auth.uid() and created_at > now() - interval '15 minutes';
  if v_failures >= 5 then
    return jsonb_build_object('error', 'locked', 'minutes', greatest(1, ceil(extract(epoch from (v_oldest + interval '15 minutes' - now())) / 60)));
  end if;

  select r.password_hash, coalesce(nullif(btrim(p.display_name), ''), p.login, 'Administrador')
  into v_hash, v_name
  from public.profiles p
  join public.release_passwords r on r.admin_id = p.id
  where p.id = p_admin and p.role = 'administrador' and p.active;

  if v_hash is null or p_password is null or extensions.crypt(p_password, v_hash) <> v_hash then
    insert into public.discount_authorization_failures (requested_by) values (auth.uid());
    return jsonb_build_object('error', 'password', 'left', greatest(0, 4 - v_failures));
  end if;

  delete from public.discount_authorization_failures where requested_by = auth.uid();
  return jsonb_build_object('ok', true, 'admin_name', v_name);
end;
$$;
revoke all on function public.verify_release_password(uuid, text) from public, anon, authenticated;

-- ---------- Desconto: mesma regra de antes, usando a conferência comum ----------
create or replace function public.authorize_sale_discount(
  p_admin uuid,
  p_password text,
  p_subtotal numeric,
  p_concession numeric,
  p_anticipated boolean
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_check jsonb;
  v_row public.discount_authorizations%rowtype;
begin
  if not public.can_manage_sales() then
    raise exception 'Seu perfil não pode salvar vendas.' using errcode = '42501';
  end if;
  if p_subtotal is null or p_subtotal < 0 or p_concession is null or p_concession < 0 or p_anticipated is null then
    raise exception 'Valores da liberação inválidos.' using errcode = '22023';
  end if;

  v_check := public.verify_release_password(p_admin, p_password);
  if v_check ? 'error' then return v_check; end if;

  insert into public.discount_authorizations (admin_id, requested_by, approved_subtotal, approved_concession, anticipated_payment)
  values (p_admin, auth.uid(), round(p_subtotal, 2), round(p_concession, 2), p_anticipated)
  returning * into v_row;

  return jsonb_build_object('authorization', to_jsonb(v_row) || jsonb_build_object('admin_name', v_check->>'admin_name'));
end;
$$;

-- ---------- Quem liberou: o administrador da senha, ou quem está logado ----------
create or replace function public.customer_credit_stamp_release()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.release_open and (tg_op = 'INSERT' or not old.release_open) then
    new.released_at := now();
    -- Liberação pela senha (release_sale_credit) grava o administrador que a digitou.
    new.released_by := coalesce(nullif(current_setting('qualinutri.release_admin', true), '')::uuid, auth.uid());
    new.release_quote_number := null;
  elsif tg_op = 'UPDATE' then
    new.released_at := old.released_at;
    -- Nulo só quando o usuário que liberou é excluído.
    new.released_by := case when new.released_by is null then null else old.released_by end;
  else
    new.released_at := null;
    new.released_by := null;
  end if;
  return new;
end;
$$;
revoke all on function public.customer_credit_stamp_release() from public, anon, authenticated;

-- ---------- Liberar a próxima venda do cliente com a senha ----------
create or replace function public.release_sale_credit(p_customer uuid, p_admin uuid, p_password text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_check jsonb;
begin
  if not public.can_manage_sales() then
    raise exception 'Seu perfil não pode salvar vendas.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.customers where id = p_customer) then
    raise exception 'Cliente não encontrado.' using errcode = 'P0002';
  end if;

  v_check := public.verify_release_password(p_admin, p_password);
  if v_check ? 'error' then return v_check; end if;

  perform set_config('qualinutri.release_admin', p_admin::text, true);
  insert into public.customer_credit (customer_id, release_open) values (p_customer, true)
  on conflict (customer_id) do update set release_open = true;
  perform set_config('qualinutri.release_admin', '', true);

  return jsonb_build_object('admin_name', v_check->>'admin_name');
end;
$$;
revoke all on function public.release_sale_credit(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.release_sale_credit(uuid, uuid, text) to authenticated;

commit;
