-- Stanza straordinaria del test interno (issue #8, D158 opzione A). Pronta ma ferma: la usa solo il workflow «Stanze»
-- in modo «straordinaria», lanciato a mano DOPO la decisione di Giuseppe. Linea A (CTO).
-- · Una volta sola, a settimana già aperta (tra lunedì 9:00 e domenica 21:00 di Roma), con chi ha confermato per il
--   lunedì dopo: la stanza dura fino alla domenica di questa settimana, con la sera delle porte come sempre.
-- · Nessuno paga (gratis per tutti) e la stanza non conta: né come «prima stanza in regalo» (prima_stanza_usata) né
--   per il lavoro del lunedì dopo (stanze precedenti e storico delle coppie), così la settimana dopo si entra
--   normalmente, anche con le stesse persone. Le conferme per il lunedì dopo restano.
-- Solo aggiunte: una colonna con valore predefinito, due funzioni nuove, righe_settimana e prima_stanza_usata
-- ridefinite con un filtro in più. Nessun SQL distruttivo.

alter table public.stanze add column straordinaria boolean not null default false;

-- Funzione interna con «adesso» come argomento, per provarla a qualunque ora: non la chiama nessuno tranne il
-- proprietario (i test). Il server chiama scrivi_stanza_straordinaria(dati), che passa now().
create function public.scrivi_stanza_straordinaria_il(dati jsonb, adesso timestamptz) returns jsonb
  language plpgsql security definer set search_path = '' as $$
declare
  apre timestamptz := (dati ->> 'apre_il')::timestamptz;
  chiude timestamptz := (dati ->> 'chiude_il')::timestamptz;
  conferme_per timestamptz;
  stanza jsonb;
  membro jsonb;
  nuova uuid;
  n_stanze integer := 0;
  n_membri integer := 0;
begin
  if apre is null or chiude is null or apre <> public.prossima_apertura(apre - interval '1 second') then
    raise exception 'L''apertura deve essere un lunedì alle 9:00 di Roma.' using errcode = 'check_violation';
  end if;
  -- Domenica alle 21 di Roma della stessa settimana (calcolo sull'ora locale: vale anche col cambio d'ora).
  if chiude <> ((apre at time zone 'Europe/Rome') + interval '6 days 12 hours') at time zone 'Europe/Rome' then
    raise exception 'La chiusura deve essere la domenica alle 21:00 di Roma.' using errcode = 'check_violation';
  end if;
  if adesso is null or adesso < apre or adesso >= chiude then
    raise exception 'La stanza straordinaria si forma solo a settimana aperta.' using errcode = 'check_violation';
  end if;
  conferme_per := public.prossima_apertura(apre + interval '1 second');
  -- Lo stesso blocco del lavoro del lunedì: mai due scritture insieme.
  perform pg_advisory_xact_lock(hashtextextended('scrivi_settimana', 0));
  if exists (select 1 from public.stanze s where s.apre_il = apre) then
    return jsonb_build_object('gia_fatta', true, 'stanze', 0, 'membri', 0);
  end if;
  for stanza in select * from jsonb_array_elements(coalesce(dati -> 'stanze', '[]'::jsonb)) loop
    insert into public.stanze (tipo, citta, apre_il, chiude_il, straordinaria)
      values (stanza ->> 'tipo', nullif(stanza ->> 'citta', ''), apre, chiude, true) returning id into nuova;
    n_stanze := n_stanze + 1;
    for membro in select * from jsonb_array_elements(coalesce(stanza -> 'membri', '[]'::jsonb)) loop
      if not exists (select 1 from public.conferme_stanza c
                     where c.utente_id = (membro ->> 'utente_id')::uuid and c.apre_il = conferme_per) then
        raise exception 'Una persona senza conferma per il lunedì dopo.' using errcode = 'check_violation';
      end if;
      insert into public.membri_stanza (stanza_id, utente_id, gratis) values (nuova, (membro ->> 'utente_id')::uuid, true);
      n_membri := n_membri + 1;
    end loop;
  end loop;
  return jsonb_build_object('gia_fatta', false, 'stanze', n_stanze, 'membri', n_membri);
end $$;
revoke all on function public.scrivi_stanza_straordinaria_il(jsonb, timestamptz) from public, anon, authenticated, service_role;

create function public.scrivi_stanza_straordinaria(dati jsonb) returns jsonb
  language sql security definer set search_path = '' as $$
  select public.scrivi_stanza_straordinaria_il(dati, now())
$$;
revoke all on function public.scrivi_stanza_straordinaria(jsonb) from public, anon, authenticated;
grant execute on function public.scrivi_stanza_straordinaria(jsonb) to service_role;

-- Lavoro del lunedì: come in 20261128115237_controllo_foto.sql, in più senza le stanze straordinarie
-- (né tra le stanze precedenti né nello storico delle coppie).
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
          'consenso_cerco_il', f.consenso_cerco_il, 'eta_min', f.eta_min, 'eta_max', f.eta_max, 'raggio', f.raggio) end,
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

-- La stanza del test non consuma la prima stanza in regalo.
create or replace function public.prima_stanza_usata(p_persona uuid) returns boolean
  language sql stable security definer set search_path = '' as $$
  select coalesce(exists (select 1 from public.membri_stanza m join public.stanze s on s.id = m.stanza_id
                          where m.utente_id = p_persona and not s.straordinaria), false)
$$;
revoke all on function public.prima_stanza_usata(uuid) from public, anon, authenticated;
grant execute on function public.prima_stanza_usata(uuid) to service_role;
