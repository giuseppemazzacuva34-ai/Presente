-- Test del questionario finale della beta (issue #8 v1.2 del CPO, punto 2). Linea «sviluppatore», passo 1 (database).
-- Lo vede e lo compila solo chi è stato in una stanza della settimana scelta, solo nella finestra (dom 27/12 21:30 di
-- Roma, per 7 giorni), una volta sola. Scrive solo la persona; nessuno lo legge dal browser; il server legge solo medie,
-- conteggi e testi senza persona. Si cancella con l'account. Dati inventati, Postgres di prova.
\set ON_ERROR_STOP on
create function pg_temp.come(utente uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', utente, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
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
create function pg_temp.p(n integer) returns uuid language sql immutable as $$
  select ('c0b10000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid
$$;

begin;
-- Valori dopo il quarto e ultimo spostamento (#8 v1.5 del CPO, caso «se anche il 28/12 non si forma»: lunedì 28/12
-- nessuna stanza, onda 1 nella stanza di lunedì 4/1): stanze aperte dal 4/1 al 10/1, finestra dal 10/1 21:30 al 17/1
-- 21:30 (ora di Roma). Una riga sola.
select pg_temp.ok((select count(*) = 1 from public.questionario_beta_finestra), 'una sola finestra');
select pg_temp.ok((select stanze_dal = '2027-01-03 23:00:00+00' and stanze_al = '2027-01-10 23:00:00+00'
                     and apre = '2027-01-10 20:30:00+00' and chiude = '2027-01-17 20:30:00+00'
                   from public.questionario_beta_finestra), 'finestra spostata alla settimana del 4/1 (10/1 21:30 di Roma, 7 giorni)');
-- Criteri v1.5 con l'ora finta (stessa condizione di questionario_beta_per_me: apre <= ora < chiude).
create function pg_temp.aperto(ora timestamptz) returns boolean language sql as $$
  select exists (select 1 from public.questionario_beta_finestra f where ora >= f.apre and ora < f.chiude)
$$;
select pg_temp.ok(not pg_temp.aperto('2027-01-03 21:30:00+01'), 'dom 3/1 21:30 il questionario non compare');
select pg_temp.ok(not pg_temp.aperto('2027-01-10 21:29:00+01'), 'dom 10/1 21:29 non compare ancora');
select pg_temp.ok(pg_temp.aperto('2027-01-10 21:30:00+01'), 'dom 10/1 21:30 il questionario compare');
select pg_temp.ok(pg_temp.aperto('2027-01-17 21:29:00+01'), 'dom 17/1 21:29 compare ancora');
select pg_temp.ok(not pg_temp.aperto('2027-01-17 21:31:00+01'), 'dom 17/1 21:31 non compare più');

insert into auth.users (id, email) select pg_temp.p(n), 'qb' || n || '@example.com' from generate_series(1, 4) n;
insert into public.profili (id, nome, data_nascita, provincia, mi_presento_come)
  select pg_temp.p(n), 'Prova', '1990-01-01', 'MI', 'donna' from generate_series(1, 4) n;
-- p1, p2 nella stanza della settimana; p3 in una stanza di un'altra settimana; p4 mai in stanza.
insert into public.stanze (id, tipo, apre_il, chiude_il) values
  ('c0b15555-0000-4000-8000-000000000001', 'italia', now() - interval '3 days', now() + interval '2 days'),
  ('c0b15555-0000-4000-8000-000000000002', 'italia', now() - interval '20 days', now() - interval '14 days');
insert into public.membri_stanza (stanza_id, utente_id) values
  ('c0b15555-0000-4000-8000-000000000001', pg_temp.p(1)), ('c0b15555-0000-4000-8000-000000000001', pg_temp.p(2)),
  ('c0b15555-0000-4000-8000-000000000002', pg_temp.p(3));
-- Per la prova la settimana è quella della stanza 1 e la finestra è aperta adesso.
update public.questionario_beta_finestra set stanze_dal = now() - interval '4 days', stanze_al = now() + interval '3 days',
  apre = now() - interval '1 hour', chiude = now() + interval '1 day';

select pg_temp.come(pg_temp.p(1));
select pg_temp.ok(public.questionario_beta_per_me() is true, 'chi è stato in stanza vede il questionario');
select pg_temp.ok(pg_temp.rifiutato($q$insert into public.questionario_beta (utente_id, d1, d2, d4, d5)
  values (auth.uid(), 6, 5, 3, 3)$q$), 'la domanda 1 va da 1 a 5: 6 è rifiutato');
select pg_temp.ok(pg_temp.rifiutato($q$insert into public.questionario_beta (utente_id, d2) values (auth.uid(), 11)$q$),
  'la domanda 2 va da 0 a 10: 11 è rifiutato');
select pg_temp.ok(pg_temp.rifiutato($q$insert into public.questionario_beta (utente_id, d3) values (auth.uid(), repeat('a', 501))$q$),
  'testo libero oltre 500 caratteri rifiutato');
select pg_temp.ok(pg_temp.rifiutato($q$insert into public.questionario_beta (utente_id) values (auth.uid())$q$),
  'un questionario tutto vuoto è rifiutato');
-- Passo 2: il telefono non manda chi risponde, lo prende la tabella dal token (default auth.uid()).
insert into public.questionario_beta (d1, d2, d3, d4, d5, d6)
  values (4, 9, 'al passo della voce', 5, 2, 'più tempo per le chiamate');
select pg_temp.ok(true, 'la persona risponde (tutte le domande), senza dire chi è: lo dice il token');
select pg_temp.ok(pg_temp.rifiutato($q$insert into public.questionario_beta (d1) values (5)$q$),
  'seconda risposta rifiutata');
select pg_temp.ok(public.questionario_beta_per_me() is false, 'dopo la risposta il questionario non si vede più');
select pg_temp.ok(pg_temp.rifiutato('select * from public.questionario_beta'), 'nemmeno chi ha risposto rilegge le risposte');
select pg_temp.ok(pg_temp.rifiutato($q$update public.questionario_beta set d1 = 1$q$), 'le risposte non si modificano');
select pg_temp.ok(pg_temp.rifiutato($q$insert into public.questionario_beta (utente_id, d1) values ('c0b10000-0000-4000-8000-000000000002', 5)$q$),
  'non si risponde a nome di un''altra persona');
reset role;

select pg_temp.come(pg_temp.p(3));
select pg_temp.ok(public.questionario_beta_per_me() is false, 'chi è stato in stanza un''altra settimana non lo vede');
select pg_temp.ok(pg_temp.rifiutato($q$insert into public.questionario_beta (utente_id, d1) values (auth.uid(), 5)$q$),
  'e non può rispondere');
reset role;
select pg_temp.come(pg_temp.p(4));
select pg_temp.ok(public.questionario_beta_per_me() is false, 'chi non è stato in una stanza non lo vede');
select pg_temp.ok(pg_temp.rifiutato($q$insert into public.questionario_beta (utente_id, d1) values (auth.uid(), 5)$q$),
  'e non può rispondere');
reset role;

-- Fuori dalla finestra: prima delle 21:30 di domenica e dopo i 7 giorni.
update public.questionario_beta_finestra set apre = now() + interval '1 hour', chiude = now() + interval '7 days';
select pg_temp.come(pg_temp.p(2));
select pg_temp.ok(public.questionario_beta_per_me() is false, 'prima dell''apertura non si vede');
select pg_temp.ok(pg_temp.rifiutato($q$insert into public.questionario_beta (utente_id, d1) values (auth.uid(), 5)$q$),
  'prima dell''apertura non si risponde');
reset role;
update public.questionario_beta_finestra set apre = now() - interval '8 days', chiude = now() - interval '1 day';
select pg_temp.come(pg_temp.p(2));
select pg_temp.ok(public.questionario_beta_per_me() is false, 'dopo i 7 giorni non si vede più');
reset role;

-- Nessuna lettura dal browser, né anonima né autenticata; la finestra non si cambia dal browser.
set local role anon;
select pg_temp.ok(pg_temp.rifiutato('select * from public.questionario_beta'), 'con la chiave anon nessuno legge le risposte');
select pg_temp.ok(pg_temp.rifiutato('select public.riepilogo_questionario_beta()'), 'anon non legge il riepilogo');
reset role;
select pg_temp.come(pg_temp.p(2));
select pg_temp.ok(pg_temp.rifiutato('select public.riepilogo_questionario_beta()'), 'authenticated non legge il riepilogo');
select pg_temp.ok(pg_temp.rifiutato('select public.testi_questionario_beta()'), 'authenticated non legge i testi');
select pg_temp.ok(pg_temp.rifiutato($q$update public.questionario_beta_finestra set apre = now()$q$),
  'authenticated non sposta la finestra');
reset role;

-- Il server: solo numeri e testi senza persona.
set local role service_role;
select pg_temp.ok((select risposte = 1 and media_d1 = 4 and media_d2 = 9 and media_d4 = 5 and media_d5 = 2 and d5_bassi = 1
                   from public.riepilogo_questionario_beta()), 'riepilogo: conteggi e medie, d5 ≤ 2 contati');
select pg_temp.ok((select count(*) = 1 and bool_and(d3 = 'al passo della voce' and d6 = 'più tempo per le chiamate')
                   from public.testi_questionario_beta()), 'testi senza persona per i report');
reset role;

-- Si cancella con l'account.
delete from auth.users where id = pg_temp.p(1);
select pg_temp.ok((select count(*) = 0 from public.questionario_beta), 'cancellato l''account, la risposta sparisce');
rollback;
