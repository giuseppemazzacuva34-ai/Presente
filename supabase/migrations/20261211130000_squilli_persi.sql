-- Fase 2 · issue #4 · spec v1.5 del CPO (11/12), punto 1: «Chiamata persa» nella beta, senza push (D159 A).
-- Quando uno squillo scade senza risposta il server (Durable Object della chiamata) segna «squillo perso»: solo chi
-- chiama, chi riceve, la stanza e quando. Nessun dato nuovo. Al rientro chi riceve vede «<nome> ha provato a chiamarti».
--   · squilli_persi: una riga per chiamante e persona chiamata nella stanza (stesso chiamante → una riga, ora dell'ultimo
--     squillo). La legge e la scrive solo il server (ruolo di servizio): nessuna regola per il telefono.
--   · segna_squillo_perso(chi, con, quando) → 'ok' | 'fuori': solo tra due persone della stessa stanza aperta.
--   · chiamate_perse(utente) → (chi, quando), dal più recente. Non mostra chi è bloccato (nei due versi), sospeso o
--     uscito dalla stanza, né chi è stato chiamato o ha chiamato dopo lo squillo. A stanza chiusa: niente.
--   · chiamata_persa_vista(utente, chi) → righe tolte («Ho capito»; chi null = tutte le mie).
--   · pulisci_squilli_persi() cancella i segni delle stanze chiuse (lavoro orario del Worker, quindi entro un'ora dalle
--     21:00 della domenica); pulisci_stanze_chiuse() (lavoro del lunedì) lo fa anche lei.
-- Gli squilli persi non contano nei limiti (5 al giorno, 3 con la stessa persona): i limiti leggono solo public.chiamate.
-- Solo aggiunte e «create or replace» con la stessa firma; niente SQL distruttivo.

create table public.squilli_persi (
  stanza_id uuid not null references public.stanze (id) on delete cascade,
  chi uuid not null references auth.users (id) on delete cascade,
  con uuid not null references auth.users (id) on delete cascade,
  quando timestamptz not null,
  primary key (stanza_id, con, chi),
  constraint mai_con_se_stessi check (chi <> con)
);

alter table public.squilli_persi enable row level security;
revoke all on public.squilli_persi from anon, authenticated;
grant select, insert, update, delete on public.squilli_persi to service_role;

create function public.segna_squillo_perso(p_chi uuid, p_con uuid, p_quando timestamptz) returns text
  language plpgsql security definer set search_path = '' as $$
declare
  stanza uuid;
begin
  if p_chi is null or p_con is null or p_chi = p_con or p_quando is null then return 'fuori'; end if;
  stanza := (public.stanza_aperta_di(p_con)).id;
  if stanza is null or stanza is distinct from (public.stanza_aperta_di(p_chi)).id then return 'fuori'; end if;
  insert into public.squilli_persi (stanza_id, chi, con, quando) values (stanza, p_chi, p_con, p_quando)
    on conflict (stanza_id, con, chi) do update set quando = greatest(public.squilli_persi.quando, excluded.quando);
  return 'ok';
end $$;

create function public.chiamate_perse(p_utente uuid) returns table (chi uuid, quando timestamptz)
  language sql stable security definer set search_path = '' as $$
  select sp.chi, sp.quando
  from public.squilli_persi sp
  where sp.con = p_utente
    and sp.stanza_id = (public.stanza_aperta_di(p_utente)).id
    and (public.stanza_aperta_di(sp.chi)).id = sp.stanza_id
    and not public.bloccati_tra(p_utente, sp.chi)
    and not public.sospeso(sp.chi)
    and not exists (select 1 from public.chiamate c
                    where ((c.chi = sp.chi and c.con = p_utente) or (c.chi = p_utente and c.con = sp.chi))
                      and c.inizio >= sp.quando)
  order by sp.quando desc
$$;

create function public.chiamata_persa_vista(p_utente uuid, p_chi uuid) returns integer
  language plpgsql security definer set search_path = '' as $$
declare
  n integer;
begin
  delete from public.squilli_persi where con = p_utente and (p_chi is null or chi = p_chi);
  get diagnostics n = row_count;
  return n;
end $$;

create function public.pulisci_squilli_persi() returns integer
  language plpgsql security definer set search_path = '' as $$
declare
  n integer;
begin
  delete from public.squilli_persi sp using public.stanze s where s.id = sp.stanza_id and s.chiude_il <= now();
  get diagnostics n = row_count;
  return n;
end $$;

-- Come in 20261113220000_richiameresti.sql, in più i segni degli squilli persi.
create or replace function public.pulisci_stanze_chiuse() returns jsonb
  language plpgsql security definer set search_path = '' as $$
declare
  carte integer;
  risposte integer;
  squilli integer;
begin
  carte := public.pulisci_carte_viste();
  delete from public.richiameresti r using public.stanze s where s.id = r.stanza_id and s.chiude_il <= now();
  get diagnostics risposte = row_count;
  squilli := public.pulisci_squilli_persi();
  return jsonb_build_object('carte_viste', carte, 'richiameresti', risposte, 'squilli_persi', squilli);
end $$;

revoke all on function public.segna_squillo_perso(uuid, uuid, timestamptz) from public, anon, authenticated;
revoke all on function public.chiamate_perse(uuid) from public, anon, authenticated;
revoke all on function public.chiamata_persa_vista(uuid, uuid) from public, anon, authenticated;
revoke all on function public.pulisci_squilli_persi() from public, anon, authenticated;
grant execute on function public.segna_squillo_perso(uuid, uuid, timestamptz) to service_role;
grant execute on function public.chiamate_perse(uuid) to service_role;
grant execute on function public.chiamata_persa_vista(uuid, uuid) to service_role;
grant execute on function public.pulisci_squilli_persi() to service_role;
