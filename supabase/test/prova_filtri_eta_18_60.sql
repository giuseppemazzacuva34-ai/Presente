-- #3 spec v1.5 DEFINITIVA (D146 A) punto 2: filtri «da / a» solo 18–60. Dati inventati.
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
  ('7a7a7a7a-0001-4000-8000-000000000001', 'f1@example.com'), ('7a7a7a7a-0002-4000-8000-000000000002', 'f2@example.com');
insert into public.filtri (utente_id) values ('7a7a7a7a-0001-4000-8000-000000000001'), ('7a7a7a7a-0002-4000-8000-000000000002');

select pg_temp.ok(not pg_temp.rifiutato($$update public.filtri set eta_min = 18, eta_max = 60 where utente_id = '7a7a7a7a-0001-4000-8000-000000000001'$$),
  'filtri 18–60 accettati');
select pg_temp.ok(pg_temp.rifiutato($$update public.filtri set eta_max = 61 where utente_id = '7a7a7a7a-0001-4000-8000-000000000001'$$),
  'età massima 61 rifiutata');
select pg_temp.ok(pg_temp.rifiutato($$update public.filtri set eta_min = 17 where utente_id = '7a7a7a7a-0001-4000-8000-000000000001'$$),
  'età minima 17 rifiutata');
select pg_temp.ok(pg_temp.rifiutato($$update public.filtri set eta_min = 70, eta_max = 99 where utente_id = '7a7a7a7a-0002-4000-8000-000000000002'$$),
  'età 70–99 rifiutata');
select pg_temp.ok((select eta_min = 18 and eta_max = 60 from public.filtri where utente_id = '7a7a7a7a-0001-4000-8000-000000000001'),
  'i valori validi restano');
rollback;

-- La regola della migrazione sui valori vecchi (stessa espressione): 25–99 → 25–60, 65–99 → 60–60, 18–40 invariato.
select pg_temp.ok(
  (select array_agg(least(greatest(v, 18), 60) order by o) from unnest(array[25, 99, 65, 99, 18, 40]) with ordinality as t(v, o))
  = array[25, 60, 60, 60, 18, 40]::int[], 'riporto dei valori vecchi dentro 18–60');
