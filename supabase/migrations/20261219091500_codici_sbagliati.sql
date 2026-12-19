-- Blocco dei codici sbagliati lato server (issue #2 v1.2, richiesta del CISO del 18/12). Linea «sviluppatore».
-- Regola della spec: massimo 5 codici sbagliati di fila; al 6° il server rifiuta anche il codice giusto finché non parte
-- una nuova email. Il blocco scade comunque 1 ora dopo l'ultimo codice sbagliato (il codice vale 1 ora).
--
-- Due pezzi:
--  1. contatore per email, letto e scritto SOLO dal Worker (/app/api/codice) con la chiave del server;
--  2. aggancio «Custom Access Token» (blocco_codici_hook): Supabase Auth lo chiama prima di dare ogni token e lo nega
--     a un'email bloccata, così il blocco vale anche per chi manda il codice direttamente a Supabase. Si attiva nel
--     pannello Supabase (Authentication › Hooks); finché non è attivo la funzione esiste ma non fa nulla.
--
-- L'email non si salva mai: solo l'impronta sha256('presente-codici:' || email minuscola), 64 caratteri esadecimali.

create table public.codici_sbagliati (
  impronta text primary key check (impronta ~ '^[0-9a-f]{64}$'),
  sbagliati integer not null default 0 check (sbagliati >= 0),
  aggiornato timestamptz not null default now()
);
comment on table public.codici_sbagliati is 'Codici di accesso sbagliati per impronta dell''email (#2 v1.2). Solo server e Supabase Auth.';
alter table public.codici_sbagliati enable row level security;
revoke all on public.codici_sbagliati from public, anon, authenticated;
grant select, insert, update, delete on public.codici_sbagliati to service_role;
grant select on public.codici_sbagliati to supabase_auth_admin;
create policy "Supabase Auth legge i blocchi" on public.codici_sbagliati for select to supabase_auth_admin using (true);

-- Un codice sbagliato in più; dopo 1 ora di silenzio il conteggio riparte da 1. Restituisce il totale.
create function public.codice_sbagliato(p_impronta text) returns integer
language sql security invoker set search_path = '' as $$
  insert into public.codici_sbagliati as c (impronta, sbagliati, aggiornato) values (p_impronta, 1, now())
  on conflict (impronta) do update
    set sbagliati = case when c.aggiornato < now() - interval '1 hour' then 1 else c.sbagliati + 1 end,
        aggiornato = now()
  returning sbagliati
$$;

create function public.codici_bloccati(p_impronta text) returns boolean
language sql stable security invoker set search_path = '' as $$
  select exists (select 1 from public.codici_sbagliati
                 where impronta = p_impronta and sbagliati >= 5 and aggiornato >= now() - interval '1 hour')
$$;

-- Nuova email partita (o codice giusto): si ricomincia da zero.
create function public.azzera_codici_sbagliati(p_impronta text) returns void
language sql security invoker set search_path = '' as $$
  delete from public.codici_sbagliati where impronta = p_impronta
$$;

revoke execute on function public.codice_sbagliato(text), public.codici_bloccati(text), public.azzera_codici_sbagliati(text)
  from public, anon, authenticated;
grant execute on function public.codice_sbagliato(text), public.codici_bloccati(text), public.azzera_codici_sbagliati(text)
  to service_role;

-- Aggancio «Custom Access Token»: restituisce l'evento così com'è, oppure un errore 429 se l'email è bloccata.
-- Il rinnovo della sessione (token_refresh) non si blocca: chi è già dentro resta dentro.
create function public.blocco_codici_hook(event jsonb) returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare
  email text := lower(btrim(coalesce(event -> 'claims' ->> 'email', '')));
begin
  if coalesce(event ->> 'authentication_method', '') = 'token_refresh' or email = '' then
    return event;
  end if;
  if exists (select 1 from public.codici_sbagliati
             where impronta = encode(sha256(convert_to('presente-codici:' || email, 'UTF8')), 'hex')
               and sbagliati >= 5 and aggiornato >= now() - interval '1 hour') then
    return jsonb_build_object('error', jsonb_build_object('http_code', 429,
      'message', 'Troppi tentativi. Ti mandiamo una nuova email.'));
  end if;
  return event;
end $$;

revoke execute on function public.blocco_codici_hook(jsonb) from public, anon, authenticated;
grant usage on schema public to supabase_auth_admin;
grant execute on function public.blocco_codici_hook(jsonb) to supabase_auth_admin;
