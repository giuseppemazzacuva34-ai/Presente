-- Test di miei_incontri (issue #6, spec v1 del CPO del 3/11, punto 1 «Vi incontrate»; passo 3k della linea
-- «sviluppatore-b»): l'elenco degli incontri di una persona, per raggiungere la schermata «Il vostro incontro» dalla
-- home. Solo gli incontri delle sue porte: aperti (senza esito) o chiusi da meno di 7 giorni (valutazione ed esito);
-- per ognuno porta, nome dell'altra persona, stato, scadenza e orario. Mai cognomi, email, foto o crediti.
-- Solo il server. Dati inventati, Postgres di prova.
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
  ('3a3a3a3a-0000-4000-8000-00000000003a', 'ma@example.com'), ('3b3b3b3b-0000-4000-8000-00000000003b', 'mb@example.com'),
  ('3c3c3c3c-0000-4000-8000-00000000003c', 'mc@example.com'), ('3d3d3d3d-0000-4000-8000-00000000003d', 'md@example.com'),
  ('3e3e3e3e-0000-4000-8000-00000000003e', 'me@example.com');
insert into public.profili (id, nome, data_nascita) values
  ('3a3a3a3a-0000-4000-8000-00000000003a', 'Marta', '1990-01-01'), ('3b3b3b3b-0000-4000-8000-00000000003b', 'Bruno', '1988-01-01'),
  ('3c3c3c3c-0000-4000-8000-00000000003c', 'Carlo', '1987-01-01'), ('3d3d3d3d-0000-4000-8000-00000000003d', 'Dario', '1986-01-01'),
  ('3e3e3e3e-0000-4000-8000-00000000003e', 'Elena', '1991-01-01');
insert into public.stanze (id, tipo, apre_il, chiude_il) values
  ('7e7e7e7e-0000-4000-8000-000000000003', 'italia', now() - interval '720 hours', now() - interval '552 hours');
-- Marta ha 3 porte: con Bruno (incontro da fissare), con Carlo (avvenuto 2 giorni fa), con Dario (scaduto 9 giorni fa).
-- Elena ed Bruno hanno una porta che non è di Marta.
insert into public.porte (id, stanza_id, a, b, aperta_il) values
  ('8a8a8a8a-0000-4000-8000-00000000003b', '7e7e7e7e-0000-4000-8000-000000000003', '3a3a3a3a-0000-4000-8000-00000000003a', '3b3b3b3b-0000-4000-8000-00000000003b', now() - interval '3 days'),
  ('8a8a8a8a-0000-4000-8000-00000000003c', '7e7e7e7e-0000-4000-8000-000000000003', '3a3a3a3a-0000-4000-8000-00000000003a', '3c3c3c3c-0000-4000-8000-00000000003c', now() - interval '9 days'),
  ('8a8a8a8a-0000-4000-8000-00000000003d', '7e7e7e7e-0000-4000-8000-000000000003', '3a3a3a3a-0000-4000-8000-00000000003a', '3d3d3d3d-0000-4000-8000-00000000003d', now() - interval '25 days'),
  ('8a8a8a8a-0000-4000-8000-00000000003e', '7e7e7e7e-0000-4000-8000-000000000003', '3b3b3b3b-0000-4000-8000-00000000003b', '3e3e3e3e-0000-4000-8000-00000000003e', now() - interval '3 days');
insert into public.incontri (porta_id, scadenza, stato, orario, luogo_libero, checkin_a_il, checkin_b_il, esito, esito_il) values
  ('8a8a8a8a-0000-4000-8000-00000000003b', now() + interval '7 days', 'da_fissare', null, null, null, null, null, null),
  ('8a8a8a8a-0000-4000-8000-00000000003c', now() + interval '1 day', 'concluso', now() - interval '2 days', 'Bar della piazza',
   now() - interval '2 days', now() - interval '2 days', 'avvenuto', now() - interval '2 days'),
  ('8a8a8a8a-0000-4000-8000-00000000003d', now() - interval '9 days', 'da_fissare', null, null, null, null, 'scaduto', now() - interval '9 days'),
  ('8a8a8a8a-0000-4000-8000-00000000003e', now() + interval '7 days', 'confermato', now() + interval '20 hours', 'Caffè del porto', null, null, null, null);

select pg_temp.ok(pg_temp.rifiutato($$set local role authenticated; select public.miei_incontri('3a3a3a3a-0000-4000-8000-00000000003a')$$),
  'il telefono non può chiamarla: solo il server');
select pg_temp.ok(pg_temp.rifiutato($$set local role anon; select public.miei_incontri('3a3a3a3a-0000-4000-8000-00000000003a')$$),
  'nemmeno con la chiave anon');

set local role service_role;
create temp table r (chi text, j jsonb) on commit drop;
insert into r select 'marta', public.miei_incontri('3a3a3a3a-0000-4000-8000-00000000003a');
insert into r select 'bruno', public.miei_incontri('3b3b3b3b-0000-4000-8000-00000000003b');
insert into r select 'nessuno', public.miei_incontri('3f3f3f3f-0000-4000-8000-00000000003f');
select pg_temp.ok((select jsonb_array_length(j) = 2 from r where chi = 'marta'),
  'Marta: l''incontro da fissare e quello avvenuto da meno di 7 giorni; non quello scaduto da 9 giorni né le porte di altri');
select pg_temp.ok((select j->0->>'porta' = '8a8a8a8a-0000-4000-8000-00000000003b' and j->0->>'nome' = 'Bruno'
  and j->0->>'stato' = 'da_fissare' and j->0->>'esito' is null and (j->0->>'scadenza')::timestamptz > now() from r where chi = 'marta'),
  'prima gli incontri aperti: porta, nome dell''altra persona, stato e scadenza');
select pg_temp.ok((select j->1->>'nome' = 'Carlo' and j->1->>'esito' = 'avvenuto' and j->1->>'orario' is not null from r where chi = 'marta'),
  'poi quelli chiusi da poco, con l''esito');
select pg_temp.ok((select (select array_agg(k order by k) from jsonb_object_keys(j->0) k)
  = array['avvisato_altro', 'esito', 'luogo', 'nome', 'orario', 'porta', 'ritardo_altro', 'scadenza', 'stato'] from r where chi = 'marta'),
  'solo questi nove campi: mai email, data di nascita, foto, segnale, check-in o crediti');
select pg_temp.ok((select (j->0->>'avvisato_altro')::boolean = false and (j->0->>'ritardo_altro')::int = 0
  and (j->1->>'avvisato_altro')::boolean = false and (j->1->>'ritardo_altro')::int = 0 from r where chi = 'marta'),
  'D159: senza avvisi né ritardo dell''altra persona, avvisato_altro falso e ritardo_altro 0');
select pg_temp.ok((select j->1->>'luogo' is null and j->0->>'luogo' is null from r where chi = 'marta'),
  'D157 A: il luogo non c''è per gli incontri da fissare né per quelli conclusi');
select pg_temp.ok((select exists (select 1 from jsonb_array_elements(j) x where x->>'nome' = 'Elena' and x->>'stato' = 'confermato'
  and x->>'luogo' = 'Caffè del porto') from r where chi = 'bruno'),
  'D157 A: per l''incontro confermato c''è il luogo (per la riga del promemoria nella home)');
select pg_temp.ok((select j::text not like '%example.com%' and j::text not like '%3b3b3b3b%' from r where chi = 'marta'),
  'mai email né l''id dell''altra persona');
select pg_temp.ok((select jsonb_array_length(j) = 2 and j::text like '%Marta%' and j::text like '%Elena%' from r where chi = 'bruno'),
  'Bruno (la «a» con Elena, la «b» con Marta): vede il nome dell''altra persona in entrambe');
select pg_temp.ok((select j = '[]'::jsonb from r where chi = 'nessuno'), 'chi non ha incontri riceve un elenco vuoto');
reset role;
-- D159 (avvisi ad app aperta): Elena (la «b» con Bruno) avvisa che è già lì e dichiara 15 minuti di ritardo.
update public.incontri set avviso_qui_b_il = now(), ritardo_minuti = 15, ritardo_di = '3e3e3e3e-0000-4000-8000-00000000003e'
  where porta_id = '8a8a8a8a-0000-4000-8000-00000000003e';
set local role service_role;
select pg_temp.ok((select exists (select 1 from jsonb_array_elements(public.miei_incontri('3b3b3b3b-0000-4000-8000-00000000003b')) x
  where x->>'nome' = 'Elena' and (x->>'avvisato_altro')::boolean and (x->>'ritardo_altro')::int = 15)),
  'D159: Bruno sa che Elena lo ha avvisato che è lì e che arriva con 15 minuti di ritardo');
select pg_temp.ok((select exists (select 1 from jsonb_array_elements(public.miei_incontri('3e3e3e3e-0000-4000-8000-00000000003e')) x
  where x->>'nome' = 'Bruno' and not (x->>'avvisato_altro')::boolean and (x->>'ritardo_altro')::int = 0)),
  'D159: a Elena i suoi stessi avvisi non tornano come avvisi dell''altra persona');
reset role;
update public.incontri set esito = 'avvenuto', esito_il = now(), stato = 'concluso'
  where porta_id = '8a8a8a8a-0000-4000-8000-00000000003e';
set local role service_role;
select pg_temp.ok((select exists (select 1 from jsonb_array_elements(public.miei_incontri('3b3b3b3b-0000-4000-8000-00000000003b')) x
  where x->>'nome' = 'Elena' and not (x->>'avvisato_altro')::boolean and (x->>'ritardo_altro')::int = 0)),
  'D159: a incontro chiuso nessun avviso');
reset role;
update public.incontri set esito = null, esito_il = null, stato = 'confermato', avviso_qui_b_il = null, ritardo_minuti = 0, ritardo_di = null
  where porta_id = '8a8a8a8a-0000-4000-8000-00000000003e';
insert into public.locali (id, nome, indirizzo, provincia, area, tipo, fascia, stato) values
  ('9a9a9a9a-0000-4000-8000-00000000009a', 'Caffè Prova', 'Via Inventata 1', 'MI', null, 'caffè', null, 'visitato');
update public.incontri set luogo_libero = null, locale = '9a9a9a9a-0000-4000-8000-00000000009a'
  where porta_id = '8a8a8a8a-0000-4000-8000-00000000003e';
set local role service_role;
select pg_temp.ok((select exists (select 1 from jsonb_array_elements(public.miei_incontri('3e3e3e3e-0000-4000-8000-00000000003e')) x
  where x->>'nome' = 'Bruno' and x->>'luogo' = 'Caffè Prova')),
  'D157 A: con un locale consigliato il luogo è il nome del locale');
rollback;
