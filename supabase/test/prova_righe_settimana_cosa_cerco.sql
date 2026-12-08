-- #3 spec v1.5 (D146 A): il lavoro del lunedì riceve «cosa cerco» dai filtri per formare le stanze con risposte uguali.
-- Solo per il server: dal telefono la funzione resta chiusa. Dati inventati.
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
create temp table s as select '2026-12-14 08:00:00+00'::timestamptz as apre;
grant select on s to service_role, authenticated;
insert into auth.users (id, email) values
  ('6e6e6e6e-0001-4000-8000-000000000001', 'y1@example.com'), ('6e6e6e6e-0002-4000-8000-000000000002', 'y2@example.com');
insert into public.profili (id, nome, data_nascita, provincia, mi_presento_come, passo) values
  ('6e6e6e6e-0001-4000-8000-000000000001', 'Asia', '1990-02-02', 'MI', 'donna', 11),
  ('6e6e6e6e-0002-4000-8000-000000000002', 'Bruno', '1989-02-02', 'RM', 'uomo', 11);
insert into public.filtri (utente_id, cerco, consenso_cerco_il, consenso_versione_informativa, eta_min, eta_max, raggio, cosa_cerco) values
  ('6e6e6e6e-0001-4000-8000-000000000001', '{uomini}', now(), '1.1', 25, 45, 'italia', 'storia_seria'),
  ('6e6e6e6e-0002-4000-8000-000000000002', '{donne}', now(), '1.1', 25, 45, 'italia', null);
set local session_replication_role = replica;
insert into public.conferme_stanza (utente_id, apre_il, confermata_il) values
  ('6e6e6e6e-0001-4000-8000-000000000001', (select apre from s), (select apre from s) - interval '2 days'),
  ('6e6e6e6e-0002-4000-8000-000000000002', (select apre from s), (select apre from s) - interval '2 days');
set local session_replication_role = origin;

select pg_temp.ok(pg_temp.rifiutato($$set local role authenticated; select public.righe_settimana((select apre from s))$$),
  'righe_settimana: il telefono non la legge');
reset role;

set local role service_role;
create temp table l as select public.righe_settimana((select apre from s)) as d;
select pg_temp.ok((select x -> 'filtri' ->> 'cosa_cerco' from l, jsonb_array_elements(d -> 'righe') x
  where x -> 'profilo' ->> 'id' = '6e6e6e6e-0001-4000-8000-000000000001') = 'storia_seria',
  'righe_settimana: «cosa cerco» arriva al lavoro del lunedì');
select pg_temp.ok((select (x -> 'filtri') ? 'cosa_cerco' and x -> 'filtri' -> 'cosa_cerco' = 'null'::jsonb from l, jsonb_array_elements(d -> 'righe') x
  where x -> 'profilo' ->> 'id' = '6e6e6e6e-0002-4000-8000-000000000002'), 'righe_settimana: senza risposta arriva vuoto');
select pg_temp.ok((select x -> 'filtri' ->> 'raggio' from l, jsonb_array_elements(d -> 'righe') x
  where x -> 'profilo' ->> 'id' = '6e6e6e6e-0001-4000-8000-000000000001') = 'italia', 'righe_settimana: gli altri filtri invariati');
reset role;
rollback;
