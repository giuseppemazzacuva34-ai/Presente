-- Codici d'invito del test interno, passo 2 (issue #8 v1.1; scelta operativa del coordinatore del 30/11: i codici creati
-- dopo il 29/11 valgono fino al 6/12 alle 23:59 di Roma, fine della settimana del test). Dati inventati.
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
create function pg_temp.h(n integer) returns text language sql immutable as $$
  select lpad(to_hex(n), 64, 'b')
$$;

begin;
insert into auth.users (id, email) values ('2b5c3c5c-7777-4000-8000-000000000001', 'Tre@Example.com');

set local role service_role;
select pg_temp.ok(public.crea_inviti_tester(array[pg_temp.h(1), pg_temp.h(2), pg_temp.h(3)]) = 3, 'il server crea 3 inviti');
select pg_temp.ok((select scade = public.scadenza_invito_tester(creato) and scade > now() from public.inviti_tester where impronta = pg_temp.h(1)),
  'un codice nuovo prende la scadenza della regola v1.2 e non nasce scaduto');
-- Le prove d'uso non dipendono dal giorno in cui girano.
update public.inviti_tester set scade = now() + interval '1 day' where impronta in (pg_temp.h(1), pg_temp.h(2), pg_temp.h(3));

-- Stato di un codice, per dare il messaggio giusto (spec #8 v1.1 punto 4).
select pg_temp.ok(public.stato_invito_tester(pg_temp.h(1)) = 'valido', 'codice nuovo: valido');
select pg_temp.ok(public.stato_invito_tester(pg_temp.h(99)) = 'assente', 'codice che non esiste: assente');
select pg_temp.ok(public.riserva_invito_tester(pg_temp.h(1)) is true, 'riserva del primo codice');
select pg_temp.ok(public.stato_invito_tester(pg_temp.h(1)) = 'usato', 'codice riservato: usato');
update public.inviti_tester set scade = now() - interval '1 second' where impronta = pg_temp.h(3);
select pg_temp.ok(public.stato_invito_tester(pg_temp.h(3)) = 'scaduto', 'codice scaduto senza uso: scaduto');

-- Chi è già entrato con un invito può rientrare con la sola email (maiuscole e spazi non contano).
select pg_temp.ok(public.email_invitata('tre@example.com') is false, 'prima della conferma l''email non è invitata');
select pg_temp.ok(public.conferma_invito_tester(pg_temp.h(1), '2b5c3c5c-7777-4000-8000-000000000001') is true, 'conferma');
select pg_temp.ok(public.email_invitata(' TRE@example.com ') is true, 'dopo la conferma l''email è invitata');
select pg_temp.ok(public.email_invitata('altra@example.com') is false, 'un''altra email no');
select pg_temp.ok(public.email_invitata('') is false, 'email vuota no');
reset role;

-- Nessun accesso da browser alle funzioni nuove.
set local role authenticated;
select pg_temp.ok(pg_temp.rifiutato($q$select public.stato_invito_tester(lpad('1', 64, 'b'))$q$), 'authenticated non legge lo stato');
select pg_temp.ok(pg_temp.rifiutato($q$select public.email_invitata('tre@example.com')$q$), 'authenticated non controlla le email');
reset role;
set local role anon;
select pg_temp.ok(pg_temp.rifiutato($q$select public.stato_invito_tester(lpad('1', 64, 'b'))$q$), 'anon non legge lo stato');
select pg_temp.ok(pg_temp.rifiutato($q$select public.email_invitata('tre@example.com')$q$), 'anon non controlla le email');
reset role;
rollback;
