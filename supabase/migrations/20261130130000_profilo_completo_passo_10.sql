-- Profilo completo = passo 10 o più (30/11). L'app v4 salva «Fatto» come passo 10; i conteggi chiedevano «= 11», quindi
-- un profilo finito dopo il nuovo design non contava né per «mancano N persone» né per le famiglie delle stanze.
-- Stesse funzioni di 20261107220000_aree.sql e 20261125230000_conteggi_famiglie.sql: cambia solo il filtro del passo.

create or replace function public.conteggi_aree()
  returns table (codice text, nome text, totale integer, donne integer)
  language sql stable security definer set search_path = '' as $$
  select a.codice, a.nome, count(c.id)::integer, (count(c.id) filter (where c.mi_presento_come = 'donna'))::integer
  from public.aree a
  left join (
    select p.id, p.mi_presento_come,
           case when p.provincia_in_vigore_dal > now() then p.provincia_precedente else p.provincia end as provincia
    from public.profili p
    where p.passo >= 10 and p.data_nascita is not null
  ) c on public.area_di(c.provincia) = a.codice
  group by a.codice, a.nome
$$;

create or replace function public.conteggi_famiglie()
  returns table (codice text, famiglia text, totale integer, donne integer)
  language sql stable security definer set search_path = '' as $$
  select a, f, count(*)::integer, (count(*) filter (where c.mi_presento_come = 'donna'))::integer
  from (
    select public.area_di(case when p.provincia_in_vigore_dal > now() then p.provincia_precedente else p.provincia end) as a,
           public.famiglia_propria(p.mi_presento_come, fl.cerco) as f,
           p.mi_presento_come
    from public.profili p
    join public.filtri fl on fl.utente_id = p.id
    where p.passo >= 10 and p.data_nascita is not null and fl.cerco is not null and p.mi_presento_come is not null
  ) c
  where a is not null
  group by a, f
$$;

revoke all on function public.conteggi_aree() from public, anon, authenticated;
grant execute on function public.conteggi_aree() to service_role;
revoke all on function public.conteggi_famiglie() from public, anon, authenticated;
grant execute on function public.conteggi_famiglie() to service_role;
