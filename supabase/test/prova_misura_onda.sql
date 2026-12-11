-- Test della misura di un'onda della beta (issue #8, spec v1.3 del CPO dell'11/12, punto 3).
--   - l'ora in cui un profilo diventa completo (passo 10) la scrive il server, una volta sola; il telefono non la cambia;
--   - misura_onda_beta() dà solo numeri: invitati, completi entro 7 giorni dal proprio codice, minuti mediani,
--     stanze formate il lunedì, persone in stanza e con almeno una chiamata, risposte al questionario entro l'ora data;
--   - i profili completati prima di questa misura hanno l'ora stimata (ultimo file caricato) e si contano a parte;
--   - solo il server (service_role) la può leggere.
-- Dati inventati, Postgres di prova.
\set ON_ERROR_STOP on
create function pg_temp.ok(condizione boolean, descrizione text) returns void language plpgsql as $$
begin
  if condizione is not true then raise exception 'ERRORE %', descrizione; end if;
  raise notice 'OK   %', descrizione;
end $$;
create function pg_temp.p(n integer) returns uuid language sql immutable as $$
  select ('6b6b0000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid
$$;
create function pg_temp.rifiutato(comando text) returns boolean language plpgsql as $$
begin
  execute comando;
  return false;
exception when others then
  return true;
end $$;
create function pg_temp.m() returns jsonb language sql as $$
  select public.misura_onda_beta(now() - interval '11 days', now(),
    ((now() - interval '2 days') at time zone 'Europe/Rome')::date, now() - interval '30 minutes')
$$;

begin;
insert into auth.users (id, email) select pg_temp.p(n), 'onda' || n || '@example.com' from generate_series(1, 6) n;
-- Codici: p1-p3 e p5 creati ieri, p4 dieci giorni fa, uno ieri mai usato.
insert into public.inviti_tester (impronta, creato, scade, usato, utente)
  select lpad(to_hex(n), 64, '0'), now() - case when n = 4 then interval '10 days' else interval '1 day' end,
         now() + interval '6 days', now() - interval '1 hour', pg_temp.p(n)
  from generate_series(1, 5) n;
insert into public.inviti_tester (impronta, creato, scade) values (lpad('ff', 64, '0'), now() - interval '1 day', now() + interval '6 days');

-- Profili iniziati: p1 8 minuti fa, p2 20 minuti fa, p4 un'ora fa, p5 ancora a metà.
insert into public.profili (id, nome, data_nascita, provincia, creato_il, passo) values
  (pg_temp.p(1), 'Ada', '1990-01-01', 'RM', now() - interval '8 minutes', 9),
  (pg_temp.p(2), 'Bea', '1990-01-01', 'RM', now() - interval '20 minutes', 9),
  (pg_temp.p(4), 'Dora', '1990-01-01', 'RM', now() - interval '60 minutes', 9),
  (pg_temp.p(5), 'Elio', '1990-01-01', 'RM', now() - interval '5 minutes', 5);
select pg_temp.ok((select bool_and(completato_il is null) from public.profili), 'completato: vuoto finché il profilo è a metà');

-- 1. Passo 10 «Fatto»: l'ora la scrive il server.
update public.profili set passo = 10 where id in (pg_temp.p(1), pg_temp.p(2), pg_temp.p(4));
select pg_temp.ok((select bool_and(completato_il = now()) from public.profili where passo = 10),
  'completato: al passo 10 il server scrive l''ora');

-- Profilo completato prima di questa misura (p3): nessuna ora registrata; si stima dall'ultimo file caricato.
alter table public.profili disable trigger user;
insert into public.profili (id, nome, data_nascita, provincia, creato_il, passo)
  values (pg_temp.p(3), 'Cleo', '1990-01-01', 'RM', now() - interval '1 day', 10);
alter table public.profili enable trigger user;
insert into storage.buckets (id, name) values ('foto', 'foto') on conflict do nothing;
insert into storage.objects (bucket_id, name, owner, created_at) values
  ('foto', pg_temp.p(3)::text || '/foto-1', pg_temp.p(3), now() - interval '1 day' + interval '25 minutes'),
  ('foto', pg_temp.p(3)::text || '/foto-2', pg_temp.p(3), now() - interval '1 day' + interval '30 minutes');
-- Un aggiornamento qualsiasi di un profilo già completo non inventa un'ora.
update public.profili set nome = 'Clea' where id = pg_temp.p(3);
select pg_temp.ok((select completato_il is null from public.profili where id = pg_temp.p(3)),
  'completato: un profilo già completo prima non prende un''ora finta a un aggiornamento qualsiasi');

-- 2. Il telefono non cambia l'ora (né la anticipa né la inventa).
set local role authenticated;
set local request.jwt.claims = '{"sub": "6b6b0000-0000-4000-8000-000000000001", "role": "authenticated"}';
update public.profili set completato_il = '2020-01-01' where id = pg_temp.p(1);
set local request.jwt.claims = '{"sub": "6b6b0000-0000-4000-8000-000000000005", "role": "authenticated"}';
update public.profili set completato_il = '2020-01-01' where id = pg_temp.p(5);
reset role;
select pg_temp.ok((select completato_il = now() from public.profili where id = pg_temp.p(1)),
  'completato: il telefono non cambia l''ora già scritta');
select pg_temp.ok((select completato_il is null from public.profili where id = pg_temp.p(5)),
  'completato: il telefono non la scrive su un profilo a metà');

-- Stanza aperta due giorni fa (p1, p2, p3); una chiamata vera p1 → p2, una non riuscita p3 → p1 (durata 0).
insert into public.stanze (id, tipo, apre_il, chiude_il) values
  ('6b6b5555-0000-4000-8000-000000000001', 'italia', now() - interval '2 days', now() + interval '5 days');
insert into public.membri_stanza (stanza_id, utente_id)
  select '6b6b5555-0000-4000-8000-000000000001', pg_temp.p(n) from generate_series(1, 3) n;
insert into public.chiamate (chi, con, inizio, durata, esito) values
  (pg_temp.p(1), pg_temp.p(2), now() - interval '1 day', 300, 'tempo_scaduto'),
  (pg_temp.p(3), pg_temp.p(1), now() - interval '2 hours', 0, 'caduta');
-- Questionario: p1 un'ora fa (conta), p2 adesso (dopo l'ora data: non conta).
insert into public.questionario_beta (utente_id, d1, risposto_il) values
  (pg_temp.p(1), 4, now() - interval '1 hour'), (pg_temp.p(2), 5, now());

-- 3. La misura: solo numeri.
set local role service_role;
select pg_temp.ok((pg_temp.m() ->> 'invitati')::int = 6, 'misura: 6 codici creati nella finestra');
select pg_temp.ok((pg_temp.m() ->> 'codici_usati')::int = 5, 'misura: 5 codici usati');
select pg_temp.ok((pg_temp.m() ->> 'completi_entro_7_giorni')::int = 3,
  'misura: completi entro 7 giorni dal proprio codice (p1, p2, p3; p4 oltre i 7 giorni, p5 a metà)');
select pg_temp.ok((pg_temp.m() ->> 'percentuale_completi')::numeric = 50.0, 'misura: 3 su 6 = 50%');
select pg_temp.ok((pg_temp.m() ->> 'completi_ora_stimata')::int = 1, 'misura: un profilo con l''ora stimata dai file');
select pg_temp.ok((pg_temp.m() ->> 'minuti_mediani_profilo')::numeric = 25.0,
  'misura: minuti mediani tra inizio e fine del profilo (8, 20, 30, 60 → 25)');
select pg_temp.ok((pg_temp.m() ->> 'stanze_formate')::int = 1, 'misura: una stanza formata il lunedì dato');
select pg_temp.ok((pg_temp.m() ->> 'persone_in_stanza')::int = 3, 'misura: 3 persone in stanza');
select pg_temp.ok((pg_temp.m() ->> 'persone_con_chiamata')::int = 2,
  'misura: 2 persone con almeno una chiamata vera (la chiamata di 0 secondi non conta)');
select pg_temp.ok((pg_temp.m() ->> 'percentuale_con_chiamata')::numeric = 66.7, 'misura: 2 su 3 = 66,7%');
select pg_temp.ok((pg_temp.m() ->> 'risposte_questionario')::int = 1, 'misura: risposte arrivate entro l''ora data');
select pg_temp.ok((select count(*) = 11 from jsonb_object_keys(pg_temp.m())), 'misura: solo gli 11 numeri, nessun dato di persone');
select pg_temp.ok(pg_temp.m()::text !~ '6b6b0000', 'misura: nessun identificativo nel risultato');
reset role;

-- 4. Solo il server.
set local role authenticated;
select pg_temp.ok(pg_temp.rifiutato('select pg_temp.m()'), 'misura: authenticated non la può leggere');
reset role;
set local role anon;
select pg_temp.ok(pg_temp.rifiutato('select pg_temp.m()'), 'misura: anon non la può leggere');
reset role;
rollback;
