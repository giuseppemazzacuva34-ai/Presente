-- Test del blocco dei codici sbagliati lato server (issue #2 v1.2, richiesta del CISO del 18/12). Linea «sviluppatore».
-- Contatore per impronta dell'email (mai l'email in chiaro) + aggancio «Custom Access Token» di Supabase che nega il
-- token a un'email bloccata anche se il codice arriva a Supabase senza passare dal Worker.
-- Si esegue con scripts/test_supabase.sh. Nessun dato reale.
\set ON_ERROR_STOP on
create function pg_temp.ok(condizione boolean, descrizione text) returns void language plpgsql as $$
begin
  if condizione is not true then raise exception 'ERRORE %', descrizione; end if;
  raise notice 'OK   %', descrizione;
end $$;

begin;
-- Impronta come nel Worker: sha256('presente-codici:' || email minuscola).
create function pg_temp.imp(email text) returns text language sql as $$
  select encode(sha256(convert_to('presente-codici:' || email, 'UTF8')), 'hex') $$;

set local role service_role;
select pg_temp.ok(public.codice_sbagliato(pg_temp.imp('a@example.com')) = 1, 'primo codice sbagliato: 1');
select public.codice_sbagliato(pg_temp.imp('a@example.com')) from generate_series(2, 4);
select pg_temp.ok(not public.codici_bloccati(pg_temp.imp('a@example.com')), 'dopo 4 sbagliati non è bloccato');
select pg_temp.ok(public.codice_sbagliato(pg_temp.imp('a@example.com')) = 5, 'quinto codice sbagliato: 5');
select pg_temp.ok(public.codici_bloccati(pg_temp.imp('a@example.com')), 'dopo 5 sbagliati è bloccato');
reset role;

-- Aggancio: nega il token all'email bloccata (login con codice o link), lascia passare il rinnovo e le altre email.
select pg_temp.ok(public.blocco_codici_hook(jsonb_build_object('user_id', gen_random_uuid(), 'authentication_method', 'otp',
  'claims', jsonb_build_object('email', 'A@Example.com', 'sub', 'x'))) ? 'error', 'email bloccata: niente token (anche con maiuscole)');
select pg_temp.ok((public.blocco_codici_hook(jsonb_build_object('authentication_method', 'otp',
  'claims', jsonb_build_object('email', 'a@example.com'))) -> 'error' ->> 'http_code')::int = 429, 'errore 429 Troppi tentativi');
select pg_temp.ok(not (public.blocco_codici_hook(jsonb_build_object('authentication_method', 'token_refresh',
  'claims', jsonb_build_object('email', 'a@example.com'))) ? 'error'), 'il rinnovo della sessione non si blocca');
select pg_temp.ok(public.blocco_codici_hook(jsonb_build_object('authentication_method', 'otp',
  'claims', jsonb_build_object('email', 'b@example.com', 'sub', 'y'))) = jsonb_build_object('authentication_method', 'otp',
  'claims', jsonb_build_object('email', 'b@example.com', 'sub', 'y')), 'altra email: evento restituito identico');
select pg_temp.ok(public.blocco_codici_hook(jsonb_build_object('authentication_method', 'otp', 'claims', '{}'::jsonb)) = jsonb_build_object('authentication_method', 'otp', 'claims', '{}'::jsonb),
  'senza email (es. anonimo): evento restituito identico');

-- Dopo 1 ora dall'ultimo sbagliato il blocco scade e il conteggio riparte da 1.
update public.codici_sbagliati set aggiornato = now() - interval '61 minutes' where impronta = pg_temp.imp('a@example.com');
set local role service_role;
select pg_temp.ok(not public.codici_bloccati(pg_temp.imp('a@example.com')), 'dopo 1 ora non è più bloccato');
reset role;
select pg_temp.ok(not (public.blocco_codici_hook(jsonb_build_object('authentication_method', 'otp',
  'claims', jsonb_build_object('email', 'a@example.com'))) ? 'error'), 'dopo 1 ora l''aggancio lascia passare');
set local role service_role;
select pg_temp.ok(public.codice_sbagliato(pg_temp.imp('a@example.com')) = 1, 'dopo 1 ora il conteggio riparte da 1');
-- Nuova email: azzera.
select public.codice_sbagliato(pg_temp.imp('a@example.com')) from generate_series(2, 5);
select public.azzera_codici_sbagliati(pg_temp.imp('a@example.com'));
select pg_temp.ok(not public.codici_bloccati(pg_temp.imp('a@example.com')), 'nuova email: contatore azzerato');
reset role;

-- Impronta non valida: rifiutata.
set local role service_role;
do $$ begin
  perform public.codice_sbagliato('non-una-impronta');
  raise exception 'ERRORE impronta non valida accettata';
exception when check_violation then raise notice 'OK   impronta non valida rifiutata';
end $$;
reset role;

-- Dal browser (anon, authenticated) niente: né tabella né funzioni né aggancio.
set local role anon;
do $$ begin perform public.codice_sbagliato(repeat('a', 64)); raise exception 'ERRORE anon conta';
exception when insufficient_privilege then raise notice 'OK   anon non può contare'; end $$;
do $$ begin perform public.azzera_codici_sbagliati(repeat('a', 64)); raise exception 'ERRORE anon azzera';
exception when insufficient_privilege then raise notice 'OK   anon non può azzerare'; end $$;
do $$ begin perform 1 from public.codici_sbagliati; raise exception 'ERRORE anon legge';
exception when insufficient_privilege then raise notice 'OK   anon non legge la tabella'; end $$;
do $$ begin perform public.blocco_codici_hook('{}'::jsonb); raise exception 'ERRORE anon chiama l''aggancio';
exception when insufficient_privilege then raise notice 'OK   anon non chiama l''aggancio'; end $$;
reset role;
set local role authenticated;
do $$ begin perform public.codici_bloccati(repeat('a', 64)); raise exception 'ERRORE authenticated legge';
exception when insufficient_privilege then raise notice 'OK   authenticated non legge il blocco'; end $$;
reset role;

-- L'aggancio lo chiama Supabase Auth (ruolo supabase_auth_admin) e legge la tabella.
set local role supabase_auth_admin;
select pg_temp.ok(not (public.blocco_codici_hook(jsonb_build_object('authentication_method', 'otp',
  'claims', jsonb_build_object('email', 'c@example.com'))) ? 'error'), 'supabase_auth_admin può chiamare l''aggancio');
reset role;
select pg_temp.ok((select relrowsecurity from pg_class where oid = 'public.codici_sbagliati'::regclass), 'protezione per riga attiva');
rollback;
