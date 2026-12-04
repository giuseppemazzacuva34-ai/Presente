-- Test dell'esito «Verificata» del controllo foto (issue #6, spec v1.5 del CPO del 4/12, punto 5: «Esito (riga in
-- cima all'app alla prima apertura, come per porte e squillo — D159 A): Verificata → "Tutto a posto: puoi di nuovo
-- entrare nelle stanze."»). Una volta sola: dopo «visto» non torna. Solo il server. Linea «sviluppatore-b».
-- Dati inventati, Postgres di prova.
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
  ('7a7a7a7a-0000-4000-8000-00000000007a', 'ha@example.com'), ('7b7b7b7b-0000-4000-8000-00000000007b', 'hb@example.com'),
  ('7c7c7c7c-0000-4000-8000-00000000007c', 'hc@example.com'), ('7d7d7d7d-0000-4000-8000-00000000007d', 'hd@example.com'),
  ('7e7e7e7e-0000-4000-8000-00000000007e', 'he@example.com');
insert into public.moderatori (persona) values ('7e7e7e7e-0000-4000-8000-00000000007e');
insert into public.stanze (id, tipo, apre_il, chiude_il) values
  ('7f7f7f7f-0000-4000-8000-00000000007f', 'italia', now() - interval '720 hours', now() - interval '552 hours');
insert into public.porte (id, stanza_id, a, b, aperta_il)
  select ('7f7f7f7f-1111-4000-8000-0000000000' || s)::uuid, '7f7f7f7f-0000-4000-8000-00000000007f',
         '7a7a7a7a-0000-4000-8000-00000000007a', b, now() - interval '30 days'
  from (values ('7b', '7b7b7b7b-0000-4000-8000-00000000007b'::uuid), ('7c', '7c7c7c7c-0000-4000-8000-00000000007c'),
               ('7d', '7d7d7d7d-0000-4000-8000-00000000007d')) v(s, b);
insert into public.incontri (porta_id, scadenza, stato, orario, luogo_libero, checkin_a_il, checkin_b_il, esito, esito_il)
  select ('7f7f7f7f-1111-4000-8000-0000000000' || s)::uuid, now(), 'concluso', now() - interval '10 days', 'Bar',
         now() - interval '10 days', now() - interval '10 days', 'avvenuto', now() - interval '10 days'
  from (values ('7b'), ('7c'), ('7d')) v(s);
-- Oltre 7 giorni dall'incontro: i «No» sono visibili.
insert into public.valutazioni (porta_id, persona, valutato, presentato, foto_sue, come_in_chiamata, sicuro, creato_il) values
  ('7f7f7f7f-1111-4000-8000-00000000007b', '7b7b7b7b-0000-4000-8000-00000000007b', '7a7a7a7a-0000-4000-8000-00000000007a', 'si', 'no', 'si', true, now() - interval '10 days'),
  ('7f7f7f7f-1111-4000-8000-00000000007c', '7c7c7c7c-0000-4000-8000-00000000007c', '7a7a7a7a-0000-4000-8000-00000000007a', 'si', 'no', 'si', true, now() - interval '10 days');

set local role service_role;
select pg_temp.ok(public.esito_controllo_foto('7b7b7b7b-0000-4000-8000-00000000007b') is null, 'mai stato in controllo: nessun esito');
select pg_temp.ok(public.in_controllo_foto('7a7a7a7a-0000-4000-8000-00000000007a'), 'Ilaria è in controllo');
select pg_temp.ok(public.esito_controllo_foto('7a7a7a7a-0000-4000-8000-00000000007a') is null, 'in controllo: nessun esito');

select pg_temp.ok(public.verifica_foto('7e7e7e7e-0000-4000-8000-00000000007e', '7a7a7a7a-0000-4000-8000-00000000007a') = 'verificata',
  'il moderatore verifica');
select pg_temp.ok(public.esito_controllo_foto('7a7a7a7a-0000-4000-8000-00000000007a') = 'verificata', 'dopo la verifica: esito «verificata»');
select pg_temp.ok(public.esito_controllo_foto('7a7a7a7a-0000-4000-8000-00000000007a') = 'verificata', 'leggere non lo consuma');
select pg_temp.ok(public.esito_controllo_foto('7b7b7b7b-0000-4000-8000-00000000007b') is null, 'l''esito è solo di chi è stato verificato');

select pg_temp.ok(public.esito_controllo_foto_visto('7a7a7a7a-0000-4000-8000-00000000007a') = 1, '«Ho capito»: segnato come visto');
select pg_temp.ok(public.esito_controllo_foto('7a7a7a7a-0000-4000-8000-00000000007a') is null, 'visto: non torna più');
select pg_temp.ok(public.esito_controllo_foto_visto('7a7a7a7a-0000-4000-8000-00000000007a') = 0, 'doppio tocco: niente da segnare');

-- Nuovo controllo (due «No» nuovi dopo la verifica) e nuova verifica: l'esito torna, una volta.
insert into public.valutazioni (porta_id, persona, valutato, presentato, foto_sue, come_in_chiamata, sicuro, creato_il) values
  ('7f7f7f7f-1111-4000-8000-00000000007d', '7d7d7d7d-0000-4000-8000-00000000007d', '7a7a7a7a-0000-4000-8000-00000000007a', 'si', 'no', 'si', true, now() - interval '10 days');
update public.valutazioni set foto_sue = 'si' where porta_id = '7f7f7f7f-1111-4000-8000-00000000007b';
reset role;
update public.verifiche_foto set verificata_il = now() - interval '20 days', esito_visto_il = now() - interval '20 days'
  where persona = '7a7a7a7a-0000-4000-8000-00000000007a';
set local role service_role;
select pg_temp.ok(public.in_controllo_foto('7a7a7a7a-0000-4000-8000-00000000007a'), 'nuovo controllo dopo la verifica');
select pg_temp.ok(public.esito_controllo_foto('7a7a7a7a-0000-4000-8000-00000000007a') is null, 'di nuovo in controllo: nessun esito');
select pg_temp.ok(public.verifica_foto('7e7e7e7e-0000-4000-8000-00000000007e', '7a7a7a7a-0000-4000-8000-00000000007a') = 'verificata',
  'nuova verifica');
select pg_temp.ok(public.esito_controllo_foto('7a7a7a7a-0000-4000-8000-00000000007a') = 'verificata', 'nuova verifica: l''esito torna');

-- Solo il server: il telefono e la chiave anon non leggono né segnano.
reset role;
set local role authenticated;
set local request.jwt.claims to '{"sub": "7a7a7a7a-0000-4000-8000-00000000007a", "role": "authenticated"}';
select pg_temp.ok(pg_temp.rifiutato('select public.esito_controllo_foto(''7a7a7a7a-0000-4000-8000-00000000007a'')'),
  'il telefono non chiama esito_controllo_foto');
select pg_temp.ok(pg_temp.rifiutato('select public.esito_controllo_foto_visto(''7a7a7a7a-0000-4000-8000-00000000007a'')'),
  'il telefono non chiama esito_controllo_foto_visto');
reset role;
set local role anon;
select pg_temp.ok(pg_temp.rifiutato('select public.esito_controllo_foto(''7a7a7a7a-0000-4000-8000-00000000007a'')'),
  'la chiave anon non chiama esito_controllo_foto');
reset role;
rollback;

select pg_temp.ok(not has_table_privilege('authenticated', 'public.verifiche_foto', 'update')
  and not has_table_privilege('anon', 'public.verifiche_foto', 'update'), 'verifiche_foto: il telefono non la modifica');
