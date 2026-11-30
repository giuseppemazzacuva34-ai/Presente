-- Fase 2 · issue #6 spec v1 (CPO, 3/11), passo 5 «Promemoria» · decisione D157 A di Giuseppe (30/11) · linea «sviluppatore-b».
-- miei_incontri(persona) aggiunge un solo campo, «luogo», e SOLO per gli incontri confermati: serve alla riga nella home
-- «Domani alle <ora> incontri <nome> · <locale>» (D157 A: niente email nella beta). È lo stesso luogo che la persona
-- vede già in «Il vostro incontro»: il luogo scritto o il nome del locale consigliato (come locali_incontro). Per gli
-- altri stati «luogo» è null. Tutto il resto resta uguale:
-- stessi controlli, stesso ordine, solo il ruolo di servizio. Nessuna tabella nuova, nessuna modifica ai dati.

create or replace function public.miei_incontri(p_persona uuid) returns jsonb
  language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'porta', i.porta_id,
      'nome', pr.nome,
      'stato', i.stato,
      'scadenza', i.scadenza,
      'orario', i.orario,
      'esito', i.esito,
      'luogo', case when i.stato = 'confermato' and i.esito is null then coalesce(i.luogo_libero, l.nome) end)
    order by (i.esito is not null), coalesce(i.orario, i.scadenza), i.porta_id), '[]'::jsonb)
  from public.incontri i
  join public.porte p on p.id = i.porta_id
  left join public.profili pr on pr.id = case when p.a = p_persona then p.b else p.a end
  left join public.locali l on l.id::text = i.locale
  where (p.a = p_persona or p.b = p_persona)
    and (i.esito is null or i.esito_il > now() - interval '7 days');
$$;

revoke all on function public.miei_incontri(uuid) from public, anon, authenticated;
grant execute on function public.miei_incontri(uuid) to service_role;
