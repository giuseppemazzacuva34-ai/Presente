-- Stanza straordinaria del test interno (D158 A, solo dopo la decisione di Giuseppe): una volta sola, in settimana,
-- con chi ha confermato per il lunedì dopo. La funzione interna riceve «adesso» per provare l'orario a qualunque ora
-- giri il test; quella del server usa now(). Dati inventati.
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
-- Settimana del 30/11/2026: apre lunedì 30/11 alle 9 di Roma (8 UTC), chiude domenica 6/12 alle 21 (20 UTC).
create temp table s as select '2026-11-30 08:00:00+00'::timestamptz as apre, '2026-12-06 20:00:00+00'::timestamptz as chiude,
  '2026-12-07 08:00:00+00'::timestamptz as dopo, '2026-12-02 08:00:00+00'::timestamptz as mercoledi;
grant select on s to service_role, authenticated;
insert into auth.users (id, email) values
  ('5d5d5d5d-0001-4000-8000-000000000001', 'x1@example.com'), ('5d5d5d5d-0002-4000-8000-000000000002', 'x2@example.com'),
  ('5d5d5d5d-0003-4000-8000-000000000003', 'x3@example.com');
insert into public.profili (id, nome, data_nascita, provincia, mi_presento_come, passo) values
  ('5d5d5d5d-0001-4000-8000-000000000001', 'Asia', '1990-02-02', 'MI', 'donna', 11),
  ('5d5d5d5d-0002-4000-8000-000000000002', 'Bruno', '1989-02-02', 'RM', 'uomo', 11),
  ('5d5d5d5d-0003-4000-8000-000000000003', 'Carlo', '1988-02-02', 'TO', 'uomo', 11);
-- Conferme per lunedì 7/12 (le scrive il server; qui si salta il trigger per fissare la settimana del caso).
set local session_replication_role = replica;
insert into public.conferme_stanza (utente_id, apre_il, confermata_il) values
  ('5d5d5d5d-0001-4000-8000-000000000001', (select dopo from s), (select mercoledi from s) - interval '1 day'),
  ('5d5d5d5d-0002-4000-8000-000000000002', (select dopo from s), (select mercoledi from s) - interval '1 day');
set local session_replication_role = origin;

create temp table d as select jsonb_build_object('apre_il', (select apre from s), 'chiude_il', (select chiude from s),
  'stanze', jsonb_build_array(jsonb_build_object('tipo', 'italia', 'membri', jsonb_build_array(
    jsonb_build_object('utente_id', '5d5d5d5d-0001-4000-8000-000000000001'),
    jsonb_build_object('utente_id', '5d5d5d5d-0002-4000-8000-000000000002'))))) as dati;
grant select on d to service_role, authenticated;

select pg_temp.ok(pg_temp.rifiutato($$set local role authenticated; select public.scrivi_stanza_straordinaria((select dati from d))$$),
  'il telefono non scrive la stanza straordinaria');
reset role;
select pg_temp.ok(pg_temp.rifiutato($$set local role service_role; select public.scrivi_stanza_straordinaria_il((select dati from d), (select mercoledi from s))$$),
  'la funzione con «adesso» non la chiama nemmeno il server: solo i test');
reset role;
select pg_temp.ok(pg_temp.rifiutato($$select public.scrivi_stanza_straordinaria_il((select dati from d), (select apre from s) - interval '1 minute')$$),
  'prima dell''apertura della settimana: rifiutata');
select pg_temp.ok(pg_temp.rifiutato($$select public.scrivi_stanza_straordinaria_il((select dati from d), (select chiude from s))$$),
  'dopo la chiusura di domenica alle 21: rifiutata');
select pg_temp.ok(pg_temp.rifiutato($$select public.scrivi_stanza_straordinaria_il((select dati from d) || jsonb_build_object('chiude_il', (select chiude from s) - interval '1 hour'),
  (select mercoledi from s))$$), 'chiusura diversa da domenica alle 21 di Roma: rifiutata');
select pg_temp.ok(pg_temp.rifiutato($$select public.scrivi_stanza_straordinaria_il((select dati from d) || jsonb_build_object('apre_il', (select apre from s) + interval '1 hour'),
  (select mercoledi from s))$$), 'apertura che non è lunedì alle 9 di Roma: rifiutata');
select pg_temp.ok(pg_temp.rifiutato($$select public.scrivi_stanza_straordinaria_il(jsonb_set((select dati from d), '{stanze,0,membri,1,utente_id}',
  '"5d5d5d5d-0003-4000-8000-000000000003"'), (select mercoledi from s))$$), 'chi non ha confermato per lunedì 7/12 (Carlo): rifiutato');
select pg_temp.ok(not exists (select 1 from public.stanze where apre_il = (select apre from s)), 'dopo i rifiuti nessuna stanza a metà');

create temp table r as select public.scrivi_stanza_straordinaria_il((select dati from d), (select mercoledi from s)) as esito;
select pg_temp.ok((select (esito ->> 'stanze')::int = 1 and (esito ->> 'membri')::int = 2 and not (esito ->> 'gia_fatta')::boolean from r),
  'mercoledì: scrive 1 stanza con 2 persone');
select pg_temp.ok((select straordinaria and apre_il = (select apre from s) and chiude_il = (select chiude from s) from public.stanze
  where apre_il = (select apre from s)), 'la stanza è segnata come straordinaria, aperta fino a domenica alle 21');
select pg_temp.ok((select bool_and(gratis) from public.membri_stanza m join public.stanze t on t.id = m.stanza_id where t.straordinaria),
  'nella stanza straordinaria nessuno paga');
select pg_temp.ok((select (esito ->> 'gia_fatta')::boolean from (select public.scrivi_stanza_straordinaria_il((select dati from d),
  (select mercoledi from s) + interval '1 hour') as esito) x), 'una seconda volta nella stessa settimana non scrive nulla');
select pg_temp.ok((select count(*) from public.conferme_stanza where apre_il = (select dopo from s)) = 2,
  'le conferme per lunedì 7/12 restano: la settimana dopo si entra normalmente');

set local role service_role;
create temp table l as select public.righe_settimana((select dopo from s)) as d;
select pg_temp.ok((select coalesce(d -> 'stanze_precedenti', '{}'::jsonb) = '{}'::jsonb and jsonb_array_length(d -> 'storico') = 0 from l),
  'lunedì 7/12: la stanza del test non conta né come stanza precedente né nello storico');
select pg_temp.ok(public.prima_stanza_usata('5d5d5d5d-0001-4000-8000-000000000001') is false,
  'la prima stanza in regalo resta da usare dopo il test');
reset role;
rollback;
