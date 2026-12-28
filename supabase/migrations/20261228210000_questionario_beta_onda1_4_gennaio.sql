-- Questionario finale della beta (issue #8 v1.5 del CPO, caso «se anche il 28/12 non si forma»).
-- Si unisce SOLO se lunedì 28/12 il lavoro del lunedì ha scritto 0 stanze: allora l'onda 1 diventa la stanza di
-- lunedì 4/1. È l'ultimo slittamento automatico previsto dalla spec: oltre questo decide Giuseppe.
-- Va applicata prima di domenica 3/1 alle 21:30, altrimenti il questionario si aprirebbe a chi non ha fatto la settimana.
-- Stesse 6 domande, stesse regole; cambiano solo le date (ora di Roma, inverno = UTC+1):
--   stanze aperte da lunedì 4/1 00:00 a lunedì 11/1 00:00;
--   questionario da domenica 10/1 21:30 a domenica 17/1 21:30.
-- Nessun dato delle persone toccato: si aggiorna solo l'unica riga di questionario_beta_finestra.
update public.questionario_beta_finestra
   set stanze_dal = '2027-01-03 23:00:00+00',
       stanze_al  = '2027-01-10 23:00:00+00',
       apre       = '2027-01-10 20:30:00+00',
       chiude     = '2027-01-17 20:30:00+00'
 where unica;
