-- Fase 2 · issue #6 spec v1 del CPO (3/11), «Casi limite» · «Foto non sue»: «Revisione di Giuseppe» (D51 A) ·
-- linea «sviluppatore-b». L'elenco di chi è in controllo foto, per il pannello di chi decide.
--   - controlli_foto_da_verificare: solo moderatori; per ogni persona in controllo: id (serve a verifica_foto),
--     nome, scadenza (stessa di controllo_foto), «tua». Mai chi ha risposto «No» né quale incontro.
--   - Candidati: chi ha almeno un «No» a «le foto erano sue?»; il controllo vero lo decide in_controllo_foto.
-- Solo aggiunte. Tutto solo dal server (service_role).

create function public.controlli_foto_da_verificare(p_moderatore uuid)
  returns table (persona uuid, nome text, scade_il timestamptz, tua boolean)
  language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.e_moderatore(p_moderatore) then
    raise exception 'non_moderatore' using errcode = 'insufficient_privilege';
  end if;
  return query
  select x.persona, (select pr.nome from public.profili pr where pr.id = x.persona),
         (x.c ->> 'scade_il')::timestamptz, x.persona = p_moderatore
  from (
    select v.valutato as persona, public.controllo_foto(v.valutato) as c
    from (select distinct valutato from public.valutazioni where foto_sue = 'no') v
  ) x
  where (x.c ->> 'attivo')::boolean
  order by 3, 1
  limit 200;
end $$;
revoke all on function public.controlli_foto_da_verificare(uuid) from public, anon, authenticated;
grant execute on function public.controlli_foto_da_verificare(uuid) to service_role;
