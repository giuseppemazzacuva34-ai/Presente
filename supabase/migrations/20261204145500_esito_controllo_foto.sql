-- Fase 2 · issue #6 spec v1.5 del CPO (4/12), punto 5 «Esito» · «Foto non sue» · linea «sviluppatore-b».
-- «Verificata: "Tutto a posto: puoi di nuovo entrare nelle stanze." L'avviso sparisce; "Ci sarò lunedì" torna normale»,
-- come riga in cima all'app alla prima apertura (D159 A: niente email né push nella beta).
--   · verifiche_foto.esito_visto_il: quando la persona ha toccato «Ho capito». Vuoto = esito ancora da mostrare.
--   · esito_controllo_foto(persona): 'verificata' se l'ultima verifica non è ancora stata vista e la persona non è di
--     nuovo in controllo; altrimenti null. Mai chi ha verificato, mai chi aveva risposto «No».
--   · esito_controllo_foto_visto(persona): segna come viste le verifiche della persona; dice quante (0 = già fatto).
-- «Non corrisponde» arriva con la foto di controllo (D160). Solo aggiunte. Tutto solo dal server (service_role).

alter table public.verifiche_foto add column esito_visto_il timestamptz;

create function public.esito_controllo_foto(p_persona uuid) returns text
  language sql stable security definer set search_path = '' as $$
  select 'verificata'
  where p_persona is not null
    and exists (select 1 from public.verifiche_foto v where v.persona = p_persona and v.esito_visto_il is null)
    and not public.in_controllo_foto(p_persona)
$$;
revoke all on function public.esito_controllo_foto(uuid) from public, anon, authenticated;
grant execute on function public.esito_controllo_foto(uuid) to service_role;

create function public.esito_controllo_foto_visto(p_persona uuid) returns integer
  language plpgsql security definer set search_path = '' as $$
declare
  quante integer;
begin
  update public.verifiche_foto set esito_visto_il = now()
  where persona = p_persona and esito_visto_il is null;
  get diagnostics quante = row_count;
  return quante;
end $$;
revoke all on function public.esito_controllo_foto_visto(uuid) from public, anon, authenticated;
grant execute on function public.esito_controllo_foto_visto(uuid) to service_role;
