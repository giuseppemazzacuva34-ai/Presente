-- Test di «Chiamata persa» nella beta (issue #4, spec v1.5 del CPO dell'11/12, punto 1). Senza push (D159 A).
--   - squillo scaduto → una riga «squillo perso» solo sul server (chi, con, stanza, quando); nessuno la legge dal telefono;
--   - stesso chiamante più volte → una sola riga con l'ora dell'ultimo squillo;
--   - chiamante bloccato, sospeso o uscito dalla stanza, o chiamata fatta dopo lo squillo → nessuna riga;
--   - «Ho capito» la toglie; a stanza chiusa (domenica alle 21:00) le righe non si vedono e la pulizia le cancella.
-- Dati inventati, Postgres di prova.
\set ON_ERROR_STOP on
create function pg_temp.ok(condizione boolean, descrizione text) returns void language plpgsql as $$
begin
  if condizione is not true then raise exception 'ERRORE %', descrizione; end if;
  raise notice 'OK   %', descrizione;
end $$;
create function pg_temp.p(n integer) returns uuid language sql immutable as $$
  select ('5a5a0000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid
$$;
create function pg_temp.rifiutato(comando text) returns boolean language plpgsql as $$
begin
  execute comando;
  return false;
exception when others then
  return true;
end $$;
create function pg_temp.perse(n integer) returns integer language sql as $$
  select count(*)::integer from public.chiamate_perse(pg_temp.p(n))
$$;

begin;
insert into auth.users (id, email) select pg_temp.p(n), 'persa' || n || '@example.com' from generate_series(1, 8) n;
insert into public.profili (id, nome, data_nascita, citta) select pg_temp.p(n), (array['Ada','Bea','Cleo','Dora','Elio','Fede','Gino','Ivo'])[n], '1990-01-01', 'Roma' from generate_series(1, 8) n;
-- Stanza aperta (p1…p7) e stanza già chiusa (p1, p8).
insert into public.stanze (id, tipo, apre_il, chiude_il) values
  ('5a5a5555-0000-4000-8000-000000000001', 'italia', now() - interval '2 days', now() + interval '3 days'),
  ('5a5a5555-0000-4000-8000-000000000002', 'italia', now() - interval '9 days', now() - interval '2 days');
insert into public.membri_stanza (stanza_id, utente_id)
  select '5a5a5555-0000-4000-8000-000000000001', pg_temp.p(n) from generate_series(1, 7) n;
insert into public.membri_stanza (stanza_id, utente_id) values
  ('5a5a5555-0000-4000-8000-000000000002', pg_temp.p(1)), ('5a5a5555-0000-4000-8000-000000000002', pg_temp.p(8));

set local role service_role;
-- 1. Squillo perso: p2 → p1. Una riga, solo chi/con/stanza/quando.
select pg_temp.ok(public.segna_squillo_perso(pg_temp.p(2), pg_temp.p(1), now() - interval '10 minutes') = 'ok',
  'squillo perso: si segna');
select pg_temp.ok((select count(*) = 1 from public.squilli_persi), 'squillo perso: una riga');
select pg_temp.ok((select array_agg(column_name::text order by column_name::text) = array['chi', 'con', 'quando', 'stanza_id']
    from information_schema.columns where table_schema = 'public' and table_name = 'squilli_persi'),
  'squillo perso: nessun dato oltre a chi, con chi, stanza e quando');
-- Stesso chiamante di nuovo: resta una riga, con l'ora dell'ultimo squillo.
select public.segna_squillo_perso(pg_temp.p(2), pg_temp.p(1), now() - interval '2 minutes');
select public.segna_squillo_perso(pg_temp.p(2), pg_temp.p(1), now() - interval '20 minutes'); -- arriva in ritardo: non torna indietro
select pg_temp.ok((select count(*) = 1 and max(quando) > now() - interval '3 minutes' from public.squilli_persi),
  'squillo perso: stesso chiamante → una riga con l''ora dell''ultimo squillo');
select pg_temp.ok(pg_temp.perse(1) = 1 and (select chi = pg_temp.p(2) from public.chiamate_perse(pg_temp.p(1))),
  'chiamate perse: p1 vede p2');
select pg_temp.ok(pg_temp.perse(2) = 0, 'chiamate perse: chi ha chiamato non vede nulla');

-- 2. Due chiamanti → due righe, dalla più recente.
select public.segna_squillo_perso(pg_temp.p(3), pg_temp.p(1), now() - interval '1 minute');
select pg_temp.ok(pg_temp.perse(1) = 2 and (select chi = pg_temp.p(3) from public.chiamate_perse(pg_temp.p(1)) limit 1),
  'chiamate perse: due chiamanti, dal più recente');

-- 3. Fuori dalla stessa stanza aperta: niente riga.
select pg_temp.ok(public.segna_squillo_perso(pg_temp.p(8), pg_temp.p(1), now()) = 'fuori'
  and public.segna_squillo_perso(pg_temp.p(1), pg_temp.p(1), now()) = 'fuori'
  and public.segna_squillo_perso(null, pg_temp.p(1), now()) = 'fuori',
  'squillo perso: solo tra due persone della stessa stanza aperta');

-- 4. Chiamante bloccato (in un verso o nell'altro), sospeso o uscito dalla stanza: nessuna riga.
select public.segna_squillo_perso(pg_temp.p(4), pg_temp.p(1), now());
select public.segna_squillo_perso(pg_temp.p(5), pg_temp.p(1), now());
select public.segna_squillo_perso(pg_temp.p(6), pg_temp.p(1), now());
select pg_temp.ok(pg_temp.perse(1) = 5, 'chiamate perse: cinque chiamanti');
reset role;
insert into public.blocchi (chi, bloccato) values (pg_temp.p(1), pg_temp.p(4));
insert into public.lasciate_stanza (persona, stanza_id, motivo) values (pg_temp.p(5), '5a5a5555-0000-4000-8000-000000000001', 'tempo');
insert into public.blocchi (chi, bloccato) values (pg_temp.p(6), pg_temp.p(1));
set local role service_role;
select pg_temp.ok(pg_temp.perse(1) = 2, 'chiamate perse: bloccato (nei due versi) o uscito dalla stanza → nessuna riga');

-- 5. Dopo una chiamata con quella persona la riga sparisce.
insert into public.chiamate (chi, con, inizio, durata, esito) values (pg_temp.p(1), pg_temp.p(3), now() + interval '1 second', 120, 'chiusa');
select pg_temp.ok(pg_temp.perse(1) = 1 and (select chi = pg_temp.p(2) from public.chiamate_perse(pg_temp.p(1))),
  'chiamate perse: dopo la chiamata con quella persona la riga sparisce');

-- 6. «Ho capito»: solo le mie, solo quella persona (o tutte).
select public.segna_squillo_perso(pg_temp.p(7), pg_temp.p(1), now());
select public.segna_squillo_perso(pg_temp.p(1), pg_temp.p(2), now());
select pg_temp.ok(public.chiamata_persa_vista(pg_temp.p(1), pg_temp.p(2)) = 1 and pg_temp.perse(1) = 1 and pg_temp.perse(2) = 1,
  '«Ho capito»: toglie solo la riga di quella persona, solo per me');
select pg_temp.ok(public.chiamata_persa_vista(pg_temp.p(1), null) >= 1 and pg_temp.perse(1) = 0, '«Ho capito» su «Vedi»: tutte le mie');

-- 7. Stanza chiusa (domenica 21:00): non si vede più nulla e la pulizia cancella.
select public.segna_squillo_perso(pg_temp.p(3), pg_temp.p(2), now());
reset role;
update public.stanze set apre_il = now() - interval '7 days', chiude_il = now() - interval '1 second'
  where id = '5a5a5555-0000-4000-8000-000000000001';
set local role service_role;
select pg_temp.ok(pg_temp.perse(2) = 0, 'stanza chiusa: nessuna chiamata persa da mostrare, niente «Richiama»');
select pg_temp.ok(public.pulisci_squilli_persi() = 2, 'stanza chiusa: la pulizia cancella i segni rimasti');
select pg_temp.ok((select count(*) = 0 from public.squilli_persi), 'stanza chiusa: dopo la pulizia i segni non esistono più');
select pg_temp.ok((public.pulisci_stanze_chiuse() ->> 'squilli_persi') is not null, 'pulizia del lunedì: conta anche i segni');
reset role;

-- 8. Dal telefono nessuno legge, scrive o chiama le funzioni.
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.p(1), 'role', 'authenticated')::text, true);
select pg_temp.ok(pg_temp.rifiutato('select * from public.squilli_persi')
  and pg_temp.rifiutato($$insert into public.squilli_persi values ('5a5a5555-0000-4000-8000-000000000001', '5a5a0000-0000-4000-8000-000000000002', '5a5a0000-0000-4000-8000-000000000001', now())$$)
  and pg_temp.rifiutato($$select public.chiamate_perse('5a5a0000-0000-4000-8000-000000000001')$$)
  and pg_temp.rifiutato($$select public.segna_squillo_perso('5a5a0000-0000-4000-8000-000000000002', '5a5a0000-0000-4000-8000-000000000001', now())$$)
  and pg_temp.rifiutato($$select public.chiamata_persa_vista('5a5a0000-0000-4000-8000-000000000001', null)$$),
  'telefono (authenticated): niente lettura, scrittura o funzioni');
reset role;
set local role anon;
select pg_temp.ok(pg_temp.rifiutato('select * from public.squilli_persi'), 'chiave anon: nessuna lettura');
reset role;
rollback;
