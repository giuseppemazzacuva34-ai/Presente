-- Misura di un'onda della beta (issue #8, spec v1.3 del CPO dell'11/12, punto 3). Linea «sviluppatore».
-- Il 21/12 alle 12:00 il CPO scrive in #8 i numeri dell'onda 1: servono l'ora in cui ogni profilo è diventato completo
-- e un conteggio che non esca mai dal server. Solo numeri: nessun nome, email, id o risposta.
--
-- 1. profili.completato_il: la scrive il server (ora del database) quando il passo arriva a 10 «Fatto», una volta sola.
--    Il telefono non la può scrivere, anticipare o cancellare (stessa idea di regole_accettate_il, revisione CISO 30/10).
--    I profili completati prima di questa migrazione restano senza ora: la misura la stima e li conta a parte.
-- 2. misura_onda_beta(inviti_dal, inviti_al, lunedi, questionario_entro) → jsonb con 11 numeri:
--    - invitati / codici_usati: codici creati nella finestra e quanti sono stati usati;
--    - completi_entro_7_giorni / percentuale_completi: profilo completo entro 7 giorni dalla creazione del proprio codice;
--    - completi_ora_stimata: quanti di questi hanno l'ora stimata (ultimo file voce/foto caricato, altrimenti ultimo
--      aggiornamento del profilo), perché completati prima di questa migrazione;
--    - minuti_mediani_profilo: mediana dei minuti tra inizio del profilo e profilo completo (tutti i completi dell'onda);
--    - stanze_formate: stanze che aprono il lunedì dato (ora di Roma);
--    - persone_in_stanza / persone_con_chiamata / percentuale_con_chiamata: chi è in quelle stanze e chi ha fatto o
--      ricevuto almeno una chiamata durata più di 0 secondi mentre la stanza era aperta;
--    - risposte_questionario: risposte al questionario della beta arrivate entro l'ora data.
--    Solo service_role (si legge dal pannello SQL o dal server), come conteggi_aree().

alter table public.profili add column completato_il timestamptz;

create function public.completato_dal_server() returns trigger
  language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and old.completato_il is not null then
    new.completato_il := old.completato_il;                    -- già scritta: non cambia più
  elsif new.passo >= 10 and (tg_op = 'INSERT' or old.passo < 10) then
    new.completato_il := now();                                -- il profilo diventa completo adesso
  elsif tg_op = 'UPDATE' then
    new.completato_il := old.completato_il;                    -- nessun valore dal telefono (resta vuota)
  else
    new.completato_il := null;
  end if;
  return new;
end $$;

create trigger profili_completato_dal_server
  before insert or update on public.profili
  for each row execute function public.completato_dal_server();

create function public.misura_onda_beta(p_inviti_dal timestamptz, p_inviti_al timestamptz, p_lunedi date,
                                        p_questionario_entro timestamptz)
  returns jsonb language sql stable security definer set search_path = '' as $$
  with inviti as (
    select i.creato, i.usato, i.utente from public.inviti_tester i
    where i.creato >= p_inviti_dal and i.creato < p_inviti_al
  ),
  completi as (
    select i.creato as invito, p.creato_il as inizio, p.completato_il is null as stimata,
           coalesce(p.completato_il,
                    (select max(o.created_at) from storage.objects o
                     where o.bucket_id in ('voci', 'foto') and (storage.foldername(o.name))[1] = p.id::text),
                    p.aggiornato_il) as fine
    from inviti i join public.profili p on p.id = i.utente
    where p.passo >= 10
  ),
  entro as (select * from completi where fine <= invito + interval '7 days'),
  stanze as (
    select s.id, s.apre_il, s.chiude_il from public.stanze s
    where (s.apre_il at time zone 'Europe/Rome')::date = p_lunedi
  ),
  persone as (
    select distinct m.utente_id,
           exists (select 1 from public.chiamate c
                   where (c.chi = m.utente_id or c.con = m.utente_id) and c.durata > 0
                     and c.inizio >= s.apre_il and c.inizio < s.chiude_il) as chiamata
    from stanze s join public.membri_stanza m on m.stanza_id = s.id
  ),
  conti as (
    select (select count(*) from inviti) as invitati,
           (select count(*) from inviti where usato is not null) as usati,
           (select count(*) from entro) as entro7,
           (select count(*) from entro where stimata) as stimati,
           (select percentile_cont(0.5) within group (order by extract(epoch from (fine - inizio)) / 60)
              from completi where fine >= inizio) as mediana,
           (select count(*) from stanze) as stanze,
           (select count(distinct utente_id) from persone) as in_stanza,
           (select count(distinct utente_id) from persone where chiamata) as con_chiamata,
           (select count(*) from public.questionario_beta q where q.risposto_il <= p_questionario_entro) as risposte
  )
  select jsonb_build_object(
    'invitati', invitati,
    'codici_usati', usati,
    'completi_entro_7_giorni', entro7,
    'percentuale_completi', case when invitati > 0 then round(100.0 * entro7 / invitati, 1) end,
    'completi_ora_stimata', stimati,
    'minuti_mediani_profilo', round(mediana::numeric, 1),
    'stanze_formate', stanze,
    'persone_in_stanza', in_stanza,
    'persone_con_chiamata', con_chiamata,
    'percentuale_con_chiamata', case when in_stanza > 0 then round(100.0 * con_chiamata / in_stanza, 1) end,
    'risposte_questionario', risposte)
  from conti
$$;

revoke all on function public.completato_dal_server() from public, anon, authenticated;
revoke all on function public.misura_onda_beta(timestamptz, timestamptz, date, timestamptz) from public, anon, authenticated;
grant execute on function public.misura_onda_beta(timestamptz, timestamptz, date, timestamptz) to service_role;
