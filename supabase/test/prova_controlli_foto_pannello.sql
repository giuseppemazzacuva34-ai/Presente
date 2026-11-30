-- Test dell'elenco «Foto non sue» nel pannello di chi decide (issue #6, spec v1 «Casi limite»: «Revisione di Giuseppe»;
-- D51 A). Legge solo un moderatore; per ogni persona in controllo: id (serve a verifica_foto), nome, scadenza, «tua».
-- Mai chi ha risposto «No» né quale incontro. Dopo la verifica esce dall'elenco.
-- Linea «sviluppatore-b». Dati inventati, Postgres di prova.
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
  ('7c7c7c7c-0000-4000-8000-00000000007c', 'hc@example.com'), ('7e7e7e7e-0000-4000-8000-00000000007e', 'he@example.com');
insert into public.profili (id, nome) values ('7a7a7a7a-0000-4000-8000-00000000007a', 'Ada'),
  ('7b7b7b7b-0000-4000-8000-00000000007b', 'Bruno'), ('7c7c7c7c-0000-4000-8000-00000000007c', 'Carla');
insert into public.moderatori (persona) values ('7e7e7e7e-0000-4000-8000-00000000007e');
insert into public.stanze (id, tipo, apre_il, chiude_il) values
  ('7f7f7f7f-0000-4000-8000-00000000007f', 'italia', now() - interval '720 hours', now() - interval '552 hours');
insert into public.porte (id, stanza_id, a, b, aperta_il)
  select ('7f7f7f7f-1111-4000-8000-0000000000' || s)::uuid, '7f7f7f7f-0000-4000-8000-00000000007f',
         '7a7a7a7a-0000-4000-8000-00000000007a', b, now() - interval '30 days'
  from (values ('7b', '7b7b7b7b-0000-4000-8000-00000000007b'::uuid), ('7c', '7c7c7c7c-0000-4000-8000-00000000007c')) v(s, b);
insert into public.incontri (porta_id, scadenza, stato, orario, luogo_libero, checkin_a_il, checkin_b_il, esito, esito_il)
  select ('7f7f7f7f-1111-4000-8000-0000000000' || s)::uuid, now(), 'concluso', now() - interval '10 days', 'Bar',
         now() - interval '10 days', now() - interval '10 days', 'avvenuto', now() - interval '10 days'
  from (values ('7b'), ('7c')) v(s);

set local role service_role;
select pg_temp.ok((select count(*) = 0 from public.controlli_foto_da_verificare('7e7e7e7e-0000-4000-8000-00000000007e')),
  'controlli foto: nessuno in controllo, elenco vuoto');
-- Oltre 7 giorni dall'incontro: i due «No» su Ada sono visibili. Bruno ha un «No» solo da Ada: non basta.
insert into public.valutazioni (porta_id, persona, valutato, presentato, foto_sue, come_in_chiamata, sicuro, creato_il) values
  ('7f7f7f7f-1111-4000-8000-00000000007b', '7b7b7b7b-0000-4000-8000-00000000007b', '7a7a7a7a-0000-4000-8000-00000000007a', 'si', 'no', 'si', true, now() - interval '10 days'),
  ('7f7f7f7f-1111-4000-8000-00000000007c', '7c7c7c7c-0000-4000-8000-00000000007c', '7a7a7a7a-0000-4000-8000-00000000007a', 'si', 'no', 'si', true, now() - interval '10 days'),
  ('7f7f7f7f-1111-4000-8000-00000000007b', '7a7a7a7a-0000-4000-8000-00000000007a', '7b7b7b7b-0000-4000-8000-00000000007b', 'si', 'no', 'si', true, now() - interval '10 days');

select pg_temp.ok(pg_temp.rifiutato($q$select * from public.controlli_foto_da_verificare('7b7b7b7b-0000-4000-8000-00000000007b')$q$),
  'controlli foto: chi non è moderatore non legge l''elenco');
create temp table e on commit drop as
  select * from public.controlli_foto_da_verificare('7e7e7e7e-0000-4000-8000-00000000007e');
select pg_temp.ok((select count(*) = 1 from e), 'controlli foto: solo Ada (due «No»), non Bruno (uno solo)');
select pg_temp.ok((select persona = '7a7a7a7a-0000-4000-8000-00000000007a' and nome = 'Ada' and not tua
  and scade_il = (public.controllo_foto(persona) ->> 'scade_il')::timestamptz from e),
  'controlli foto: id, nome e la stessa scadenza di controllo_foto');
select pg_temp.ok((select (select array_agg(k order by k) from jsonb_object_keys(to_jsonb(e)) k) = array['nome', 'persona', 'scade_il', 'tua'] from e),
  'controlli foto: solo id, nome, scadenza e «tua»');
select pg_temp.ok((select to_jsonb(e)::text not like '%7b7b7b7b%' and to_jsonb(e)::text not like '%7c7c7c7c%'
  and to_jsonb(e)::text not like '%Bruno%' and to_jsonb(e)::text not like '%Carla%' and to_jsonb(e)::text not like '%7f7f7f7f%' from e),
  'controlli foto: mai chi ha risposto «No» né quale incontro');

select pg_temp.ok(public.verifica_foto('7e7e7e7e-0000-4000-8000-00000000007e', '7a7a7a7a-0000-4000-8000-00000000007a') = 'verificata',
  'controlli foto: il moderatore verifica Ada');
select pg_temp.ok((select count(*) = 0 from public.controlli_foto_da_verificare('7e7e7e7e-0000-4000-8000-00000000007e')),
  'controlli foto: dopo la verifica Ada esce dall''elenco');
reset role;
set local role authenticated;
set local request.jwt.claims to '{"sub": "7e7e7e7e-0000-4000-8000-00000000007e", "role": "authenticated"}';
select pg_temp.ok(pg_temp.rifiutato($q$select * from public.controlli_foto_da_verificare('7e7e7e7e-0000-4000-8000-00000000007e')$q$),
  'controlli foto: il telefono non legge l''elenco, neanche quello di un moderatore');
rollback;
