-- #3 spec v1.5 (D146 A) punto 1: si entra solo con 18–60 anni compiuti il giorno dell'iscrizione.
-- 61 anni compiuti → nessun profilo; 60 anni e 364 giorni → entra; chi è già iscritto e compie 61 anni resta. Dati inventati.
\set ON_ERROR_STOP on
create function pg_temp.ok(condizione boolean, descrizione text) returns void language plpgsql as $$
begin
  if condizione is not true then raise exception 'ERRORE %', descrizione; end if;
  raise notice 'OK   %', descrizione;
end $$;
create function pg_temp.rifiutato(comando text) returns boolean language plpgsql as $$
begin
  execute comando;
  return false;
exception when others then
  return true;
end $$;

begin;
insert into auth.users (id, email) values
  ('6f6f6f6f-0001-4000-8000-000000000001', 'e1@example.com'), ('6f6f6f6f-0002-4000-8000-000000000002', 'e2@example.com'),
  ('6f6f6f6f-0003-4000-8000-000000000003', 'e3@example.com'), ('6f6f6f6f-0004-4000-8000-000000000004', 'e4@example.com');

select pg_temp.ok(pg_temp.rifiutato(format($$insert into public.profili (id, data_nascita) values ('6f6f6f6f-0001-4000-8000-000000000001', %L)$$,
  (current_date - interval '61 years')::date)), 'con 61 anni compiuti il profilo non si crea');
select pg_temp.ok(not pg_temp.rifiutato(format($$insert into public.profili (id, data_nascita) values ('6f6f6f6f-0002-4000-8000-000000000002', %L)$$,
  (current_date - interval '61 years' + interval '1 day')::date)), 'con 60 anni e 364 giorni si entra');
select pg_temp.ok(not pg_temp.rifiutato(format($$insert into public.profili (id, data_nascita) values ('6f6f6f6f-0003-4000-8000-000000000003', %L)$$,
  (current_date - interval '18 years')::date)), 'con 18 anni compiuti oggi si entra');

-- Profilo creato prima senza data (passo 2): la data scritta dopo segue la stessa regola.
insert into public.profili (id) values ('6f6f6f6f-0004-4000-8000-000000000004');
select pg_temp.ok(pg_temp.rifiutato(format($$update public.profili set data_nascita = %L where id = '6f6f6f6f-0004-4000-8000-000000000004'$$,
  (current_date - interval '65 years')::date)), 'la data oltre 60 anni non si salva neanche dopo');
select pg_temp.ok((select data_nascita is null from public.profili where id = '6f6f6f6f-0004-4000-8000-000000000004'), 'la data resta vuota');

-- Chi è già iscritto e compie 61 anni resta: le altre modifiche al profilo continuano a funzionare.
set local session_replication_role = replica;
update public.profili set data_nascita = (current_date - interval '62 years')::date where id = '6f6f6f6f-0002-4000-8000-000000000002';
set local session_replication_role = origin;
select pg_temp.ok(not pg_temp.rifiutato($$update public.profili set nome = 'Gino' where id = '6f6f6f6f-0002-4000-8000-000000000002'$$),
  'chi ha già la data e supera i 60 anni resta e modifica il profilo');
rollback;
