-- Fase 2 · issue #6 spec v1 (CPO, 3/11, punto 6 «Check-in» e «Casi limite») · linea «sviluppatore-b».
-- Avvisi ad app aperta (D159, proposta del CTO del 1/12: nella beta gli avvisi «sono qui» e «in ritardo» si vedono in
-- cima all'app aperta; servono anche con le push, quando l'app è aperta). L'elenco della home aggiunge due campi,
-- solo per l'incontro confermato e ancora aperto, e solo per quello che ha fatto l'ALTRA persona:
--   avvisato_altro (vero o falso: l'altra persona ha toccato «Avvisa <nome> che sei qui»)
--   ritardo_altro  (0, 15 o 30: minuti di ritardo dichiarati dall'altra persona)
-- Mai id, mai orari del check-in. create or replace, stessa firma; il resto è uguale alla 20261130174137.

create or replace function public.miei_incontri(p_persona uuid) returns jsonb
  language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'porta', i.porta_id,
      'nome', pr.nome,
      'stato', i.stato,
      'scadenza', i.scadenza,
      'orario', i.orario,
      'esito', i.esito,
      'luogo', case when i.stato = 'confermato' and i.esito is null then coalesce(i.luogo_libero, l.nome) end,
      'avvisato_altro', coalesce(i.stato = 'confermato' and i.esito is null
        and (case when p.a = p_persona then i.avviso_qui_b_il else i.avviso_qui_a_il end) is not null, false),
      'ritardo_altro', case when i.stato = 'confermato' and i.esito is null and i.ritardo_di is not null
        and i.ritardo_di <> p_persona then i.ritardo_minuti else 0 end)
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
