-- Codici d'invito: scadenza in base al giorno di creazione (issue #8 v1.2 del CPO, 4/12). Linea «sviluppatore».
-- · Creati fino al 6/12 (ora di Roma): valgono fino al 6/12 alle 23:59 di Roma (come prima, scelta del coordinatore).
-- · Creati dal 7/12 (onda 2): valgono fino alle 23:59 di Roma del settimo giorno dalla creazione.
-- Così un codice non nasce mai scaduto. Cambia solo il valore di base: gli inviti già creati restano come sono.
-- Funzione pura, chiamabile solo dal server (service_role).

create function public.scadenza_invito_tester(p_creato timestamptz) returns timestamptz
  language sql immutable set search_path = '' as $$
  select greatest(
    timestamptz '2026-12-06 22:59:59.999+00',
    -- fine (23:59:59,999 di Roma) del settimo giorno dopo il giorno di creazione, solo per i codici creati dal 7/12
    case when (p_creato at time zone 'Europe/Rome')::date > date '2026-12-06'
      then (((p_creato at time zone 'Europe/Rome')::date + 8)::timestamp at time zone 'Europe/Rome')
           - interval '1 millisecond'
    end)
$$;

revoke all on function public.scadenza_invito_tester(timestamptz) from public, anon, authenticated;
grant execute on function public.scadenza_invito_tester(timestamptz) to service_role;

alter table public.inviti_tester alter column scade set default public.scadenza_invito_tester(now());
