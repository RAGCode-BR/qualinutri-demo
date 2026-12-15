begin;

-- Aba "Observações" do cadastro de clientes: histórico de anotações, lembrete
-- e código de integração. A coluna antiga customers.notes continua como está.
alter table public.customers
  add column notes_history jsonb not null default '[]'::jsonb
    constraint customers_notes_history_check check (jsonb_typeof(notes_history) = 'array'),
  add column note_entry text,
  add column reminder text,
  add column reminder_always boolean not null default true,
  add column reminder_until date,
  add column reminder_on_boleto boolean not null default false,
  add column integration_id text,
  add constraint customers_reminder_validity_check
    check (reminder is null or reminder_always or reminder_until is not null);

comment on column public.customers.notes_history is 'Histórico de observações {id, at, author_id, author, text}. Só cresce, pelo gatilho customers_log_note.';
comment on column public.customers.note_entry is 'Entrada de uma nova observação; o gatilho a move para notes_history e esvazia o campo.';
comment on column public.customers.reminder is 'Lembrete mostrado na venda e na ficha, sempre (reminder_always) ou até reminder_until.';

-- Autor, data e hora vêm do servidor, e usuários não alteram nem apagam o que já
-- está no histórico. Sem usuário (importação), o histórico pode vir pronto.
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
  if v_user is not null then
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

revoke all on function public.customers_log_note() from public, anon, authenticated;

create trigger customers_log_note
  before insert or update on public.customers
  for each row execute function public.customers_log_note();

-- Conferência das regras; desfaz o cadastro de teste no fim.
do $$
declare
  v_id uuid;
  v_row public.customers;
begin
  begin
    insert into public.customers (legal_name, note_entry) values ('Teste observação', ' primeira ') returning * into v_row;
    v_id := v_row.id;
    if jsonb_array_length(v_row.notes_history) <> 1 or v_row.notes_history -> 0 ->> 'text' <> 'primeira' or v_row.note_entry is not null then
      raise exception 'a observação do cadastro novo não foi registrada';
    end if;

    update public.customers set note_entry = 'segunda' where id = v_id returning * into v_row;
    if jsonb_array_length(v_row.notes_history) <> 2 or v_row.notes_history -> 1 ->> 'text' <> 'segunda' then
      raise exception 'a segunda observação não entrou no histórico';
    end if;

    raise exception using errcode = 'P0001', message = 'teste-ok';
  exception when others then
    if sqlerrm <> 'teste-ok' then raise; end if;
  end;
end;
$$;

commit;
