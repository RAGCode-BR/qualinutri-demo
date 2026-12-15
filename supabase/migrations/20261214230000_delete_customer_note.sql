begin;

-- O administrador pode apagar uma observação do histórico do cliente. Fora desta
-- função, o gatilho continua devolvendo o histórico como estava.
create or replace function public.customers_log_note()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_text text := btrim(coalesce(new.note_entry, ''), E' \t\r\n');
begin
  if v_user is not null and coalesce(current_setting('qualinutri.deleting_note', true), '') <> new.id::text then
    new.notes_history := case when tg_op = 'UPDATE' then old.notes_history else '[]'::jsonb end;
  end if;
  new.note_entry := null;
  if v_text = '' then return new; end if;
  if length(v_text) > 4000 then
    raise exception using errcode = '22023', message = 'A observação pode ter até 4.000 letras.';
  end if;

  new.notes_history := new.notes_history || jsonb_build_array(jsonb_build_object(
    'id', gen_random_uuid(),
    'at', now(),
    'author_id', v_user,
    'author', coalesce((select nullif(btrim(profile.display_name), '') from public.profiles as profile where profile.id = v_user), 'Sem autor'),
    'text', v_text
  ));
  return new;
end;
$$;

create or replace function public.delete_customer_note(p_customer_id uuid, p_note_id text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception using errcode = '42501', message = 'Somente administradores podem apagar observações.';
  end if;

  -- Vale só para este cliente e só até o fim desta função.
  perform set_config('qualinutri.deleting_note', p_customer_id::text, true);
  update public.customers as customer
  set notes_history = coalesce((
    select jsonb_agg(note.value order by note.position)
    from jsonb_array_elements(customer.notes_history) with ordinality as note(value, position)
    where note.value ->> 'id' is distinct from p_note_id
  ), '[]'::jsonb)
  where customer.id = p_customer_id
    and customer.notes_history @> jsonb_build_array(jsonb_build_object('id', p_note_id));
  if not found then
    raise exception using errcode = '22023', message = 'Esta observação já foi apagada.';
  end if;
  perform set_config('qualinutri.deleting_note', '', true);
end;
$$;

revoke all on function public.delete_customer_note(uuid, text) from public, anon;
grant execute on function public.delete_customer_note(uuid, text) to authenticated;

commit;
