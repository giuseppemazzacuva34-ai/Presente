-- Questionario finale della beta (issue #8 v1.2 del CPO, punto 2; D159 A). Linea «sviluppatore», passo 1 (database).
-- · 6 domande della v1: 1-5, 0-10, testo, 1-5, 1-5, testo (testi al massimo 500 caratteri). Facoltativo, una volta sola.
-- · Lo vede e lo compila solo chi è stato in una stanza aperta nella settimana scelta, solo nella finestra: domenica
--   13/12 dalle 21:30 di Roma, per 7 giorni. Le date stanno in questionario_beta_finestra (una riga, solo server).
-- · Tabella separata dal profilo, nessun legame con diario, chiavi o valutazioni. Scrive solo la persona (regola per
--   riga); nessuno la legge dal browser, nemmeno chi ha risposto. Il server legge solo conteggi e medie
--   (riepilogo_questionario_beta) e testi senza persona (testi_questionario_beta). Si cancella con l'account.

create table public.questionario_beta_finestra (
  unica boolean primary key default true check (unica),
  stanze_dal timestamptz not null,
  stanze_al timestamptz not null,
  apre timestamptz not null,
  chiude timestamptz not null,
  check (stanze_al > stanze_dal and chiude > apre)
);
alter table public.questionario_beta_finestra enable row level security;
revoke all on table public.questionario_beta_finestra from public, anon, authenticated;
grant select, update on public.questionario_beta_finestra to service_role;
-- Stanze aperte da lunedì 7/12 00:00 a lunedì 14/12 00:00 di Roma; finestra da dom 13/12 21:30 a dom 20/12 21:30.
insert into public.questionario_beta_finestra (stanze_dal, stanze_al, apre, chiude) values
  ('2026-12-06 23:00:00+00', '2026-12-13 23:00:00+00', '2026-12-13 20:30:00+00', '2026-12-20 20:30:00+00');

create table public.questionario_beta (
  utente_id uuid primary key references auth.users (id) on delete cascade,
  d1 smallint check (d1 between 1 and 5),
  d2 smallint check (d2 between 0 and 10),
  d3 text check (char_length(d3) between 1 and 500),
  d4 smallint check (d4 between 1 and 5),
  d5 smallint check (d5 between 1 and 5),
  d6 text check (char_length(d6) between 1 and 500),
  risposto_il timestamptz not null default now(),
  constraint almeno_una_risposta check (num_nonnulls(d1, d2, d3, d4, d5, d6) > 0)
);
alter table public.questionario_beta enable row level security;
revoke all on table public.questionario_beta from public, anon, authenticated;
grant insert (utente_id, d1, d2, d3, d4, d5, d6) on public.questionario_beta to authenticated;
grant select on public.questionario_beta to service_role;

-- Vero se la persona collegata può vedere e compilare il questionario adesso. Esce solo vero/falso.
create function public.questionario_beta_per_me() returns boolean
  language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null
    and exists (select 1 from public.questionario_beta_finestra f where now() >= f.apre and now() < f.chiude)
    and exists (
      select 1 from public.membri_stanza m
        join public.stanze s on s.id = m.stanza_id
        cross join public.questionario_beta_finestra f
      where m.utente_id = auth.uid() and s.apre_il >= f.stanze_dal and s.apre_il < f.stanze_al)
    and not exists (select 1 from public.questionario_beta q where q.utente_id = auth.uid())
$$;
revoke all on function public.questionario_beta_per_me() from public, anon;
grant execute on function public.questionario_beta_per_me() to authenticated, service_role;

create policy "risponde solo la persona, una volta, nella finestra"
  on public.questionario_beta for insert to authenticated
  with check (utente_id = auth.uid() and public.questionario_beta_per_me());

-- Per i report: solo numeri.
create function public.riepilogo_questionario_beta()
  returns table (risposte integer, media_d1 numeric, media_d2 numeric, media_d4 numeric, media_d5 numeric, d5_bassi integer)
  language sql stable security definer set search_path = '' as $$
  select count(*)::integer, round(avg(d1), 2), round(avg(d2), 2), round(avg(d4), 2), round(avg(d5), 2),
         (count(*) filter (where d5 <= 2))::integer
  from public.questionario_beta
$$;
-- Per i report: i due testi liberi, senza persona né data, in ordine casuale.
create function public.testi_questionario_beta() returns table (d3 text, d6 text)
  language sql volatile security definer set search_path = '' as $$
  select q.d3, q.d6 from public.questionario_beta q where q.d3 is not null or q.d6 is not null order by random()
$$;
revoke all on function public.riepilogo_questionario_beta() from public, anon, authenticated;
revoke all on function public.testi_questionario_beta() from public, anon, authenticated;
grant execute on function public.riepilogo_questionario_beta() to service_role;
grant execute on function public.testi_questionario_beta() to service_role;
