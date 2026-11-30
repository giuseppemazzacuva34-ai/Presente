-- Codici d'invito del test interno, passo 2 (issue #8 v1.1, D154 B). Linea «sviluppatore» (a).
-- 1. Scadenza: i codici creati dopo il 29/11 valgono fino al 6/12 alle 23:59 di Roma (22:59:59,999 UTC), fine della
--    settimana del test (scelta operativa del coordinatore del 30/11; il CPO può cambiarla venerdì). Non esistevano
--    codici al momento di questa migrazione: cambia solo il valore di base.
-- 2. stato_invito_tester: valido / usato / scaduto / assente, per il messaggio giusto (spec punto 4). Solo l'impronta
--    entra, solo una parola esce.
-- 3. email_invitata: vero se l'email appartiene a un account nato da un invito, così chi è già entrato rientra con la
--    sola email. Esce solo vero/falso, mai l'account.
-- Tutto solo dal server (service_role), come nel passo 1.

alter table public.inviti_tester alter column scade set default '2026-12-06 22:59:59.999+00';

create function public.stato_invito_tester(p_impronta text) returns text
  language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select case when usato is not null then 'usato' when scade <= now() then 'scaduto' else 'valido' end
     from public.inviti_tester where impronta = p_impronta),
    'assente')
$$;

create function public.email_invitata(p_email text) returns boolean
  language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.inviti_tester i join auth.users u on u.id = i.utente
    where length(trim(coalesce(p_email, ''))) > 0 and lower(u.email) = lower(trim(p_email))
  )
$$;

revoke all on function public.stato_invito_tester(text) from public, anon, authenticated;
revoke all on function public.email_invitata(text) from public, anon, authenticated;
grant execute on function public.stato_invito_tester(text) to service_role;
grant execute on function public.email_invitata(text) to service_role;
