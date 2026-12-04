-- Codici d'invito: regola della scadenza confermata il 4/12 (spec #8 v1.2 del CPO, punto 1; risposta del coordinatore).
-- Scadenza = il più tardi tra il 6/12 23:59 di Roma e le 23:59 di Roma del settimo giorno dalla creazione, anche per i
-- codici dell'onda 1 creati il 4-6/12 (prima valevano solo fino al 6/12). Linea «sviluppatore».
-- Funzione pura, chiamabile solo dal server (service_role): stessa firma, cambia solo il calcolo.

create or replace function public.scadenza_invito_tester(p_creato timestamptz) returns timestamptz
  language sql immutable set search_path = '' as $$
  select greatest(
    timestamptz '2026-12-06 22:59:59.999+00',
    -- fine (23:59:59,999 di Roma) del settimo giorno dopo il giorno di creazione
    (((p_creato at time zone 'Europe/Rome')::date + 8)::timestamp at time zone 'Europe/Rome') - interval '1 millisecond')
$$;

revoke all on function public.scadenza_invito_tester(timestamptz) from public, anon, authenticated;
grant execute on function public.scadenza_invito_tester(timestamptz) to service_role;

-- Codici già creati e non usati: la scadenza si può solo allungare fino alla regola, mai accorciare.
update public.inviti_tester
   set scade = public.scadenza_invito_tester(creato)
 where usato is null and scade < public.scadenza_invito_tester(creato);
