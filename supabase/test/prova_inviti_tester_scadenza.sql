-- Test della scadenza dei codici d'invito (issue #8 v1.2 del CPO, 4/12). Linea «sviluppatore».
-- Regola: i codici creati fino al 6/12 (ora di Roma) valgono fino al 6/12 alle 23:59 di Roma; quelli creati dopo valgono
-- fino alle 23:59 di Roma del settimo giorno dalla creazione. Un codice non nasce mai scaduto.
-- Si esegue con scripts/test_supabase.sh. Nessun dato reale.
\set ON_ERROR_STOP on
create function pg_temp.ok(condizione boolean, descrizione text) returns void language plpgsql as $$
begin
  if condizione is not true then raise exception 'ERRORE %', descrizione; end if;
  raise notice 'OK   %', descrizione;
end $$;

begin;
-- Criteri della spec v1.2.
select pg_temp.ok(public.scadenza_invito_tester('2026-12-08 10:00:00+01') = '2026-12-15 22:59:59.999+00',
  'codice creato l''8/12 alle 10:00: vale fino al 15/12 23:59 di Roma');
select pg_temp.ok(public.scadenza_invito_tester('2026-12-08 10:00:00+01') < '2026-12-15 23:00:00+00',
  'codice creato l''8/12: il 16/12 alle 00:00 di Roma è scaduto');
select pg_temp.ok(public.scadenza_invito_tester('2026-12-02 09:00:00+01') = '2026-12-06 22:59:59.999+00',
  'codice creato il 2/12: vale fino al 6/12 23:59 di Roma');
-- Bordi: ultimo minuto del 6/12 e primo del 7/12 (ora di Roma).
select pg_temp.ok(public.scadenza_invito_tester('2026-12-06 23:30:00+01') = '2026-12-06 22:59:59.999+00',
  'codice creato il 6/12 alle 23:30 di Roma: resta al 6/12 23:59');
select pg_temp.ok(public.scadenza_invito_tester('2026-12-07 00:10:00+01') = '2026-12-14 22:59:59.999+00',
  'codice creato il 7/12 alle 00:10 di Roma: vale fino al 14/12 23:59');
-- Ora legale (fine marzo): la mezzanotte di Roma è alle 22:00 UTC.
select pg_temp.ok(public.scadenza_invito_tester('2027-03-30 12:00:00+02') = '2027-04-06 21:59:59.999+00',
  'in ora legale la scadenza resta alle 23:59 di Roma');

-- Il valore di base della tabella usa la regola: un invito creato adesso non nasce scaduto e ha la scadenza giusta.
set local role service_role;
select pg_temp.ok(public.crea_inviti_tester(array[lpad('5', 64, 'b')]) = 1, 'il server crea un invito');
reset role;
select pg_temp.ok((select scade = public.scadenza_invito_tester(creato) and scade > now()
                   from public.inviti_tester where impronta = lpad('5', 64, 'b')),
  'un invito nuovo prende la scadenza della regola e non nasce scaduto');
-- Dal browser la funzione non si chiama.
set local role authenticated;
select pg_temp.ok(not has_function_privilege('authenticated', 'public.scadenza_invito_tester(timestamptz)', 'execute'),
  'authenticated non esegue la funzione della scadenza');
reset role;
rollback;
