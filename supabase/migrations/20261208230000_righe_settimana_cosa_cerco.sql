-- #3 spec v1.5 DEFINITIVA (D146 A, 22/11): le stanze cercano lo stesso «cosa cerco» ed età vicine.
-- Il lavoro del lunedì riceve in più «cosa_cerco» dai filtri (già salvato dal telefono al passo dei filtri).
-- Solo aggiunta: righe_settimana identica a 20261130220000_stanza_straordinaria.sql con un campo in più nei filtri.
-- Resta solo per il server (service_role); il dato non esce mai verso il telefono.

create or replace function public.righe_settimana(apre timestamptz) returns jsonb
  language sql stable security definer set search_path = '' as $$
  with confermati as (
    select c.utente_id, c.confermata_il from public.conferme_stanza c
    where c.apre_il = apre and not public.in_controllo_foto(c.utente_id)
  ),
  passate as (
    select s.id, s.apre_il from public.stanze s
    where s.apre_il < apre and s.apre_il >= apre - interval '28 days' and not s.straordinaria
  )
  select jsonb_build_object(
    'righe', coalesce((
      select jsonb_agg(jsonb_build_object(
        'profilo', jsonb_build_object('id', p.id, 'nome', p.nome, 'data_nascita', p.data_nascita, 'citta', p.citta,
          'provincia', case when p.provincia_in_vigore_dal > apre then p.provincia_precedente else p.provincia end,
          'paese', p.paese, 'mi_presento_come', p.mi_presento_come, 'passo', p.passo),
        'filtri', case when f.utente_id is null then null else jsonb_build_object('cerco', f.cerco,
          'consenso_cerco_il', f.consenso_cerco_il, 'eta_min', f.eta_min, 'eta_max', f.eta_max, 'raggio', f.raggio,
          'cosa_cerco', f.cosa_cerco) end,
        'questionario', coalesce((select jsonb_agg(jsonb_build_object('versione', q.versione, 'in_vigore_dal', q.in_vigore_dal,
          'risposte', q.risposte, 'importanza', q.importanza)) from public.questionario q where q.utente_id = p.id), '[]'::jsonb)
      ) order by p.id)
      from confermati c join public.profili p on p.id = c.utente_id
      left join public.filtri f on f.utente_id = p.id), '[]'::jsonb),
    'iscrizioni', coalesce((select jsonb_object_agg(c.utente_id, c.confermata_il) from confermati c), '{}'::jsonb),
    'stanze_precedenti', coalesce((select jsonb_object_agg(x.utente_id, x.quante) from (
      select m.utente_id, count(*) as quante from public.membri_stanza m join public.stanze s on s.id = m.stanza_id
      where s.apre_il < apre and not s.straordinaria
      group by m.utente_id) x), '{}'::jsonb),
    'storico', coalesce((select jsonb_agg(jsonb_build_object('stanza_id', m.stanza_id, 'utente_id', m.utente_id, 'apre_il', ps.apre_il))
      from public.membri_stanza m join passate ps on ps.id = m.stanza_id), '[]'::jsonb)
  )
$$;
revoke all on function public.righe_settimana(timestamptz) from public, anon, authenticated;
grant execute on function public.righe_settimana(timestamptz) to service_role;
