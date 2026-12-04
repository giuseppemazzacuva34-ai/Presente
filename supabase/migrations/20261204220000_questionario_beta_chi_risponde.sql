-- Questionario finale della beta (issue #8 v1.2 del CPO, punto 2), linea «sviluppatore», passo 2.
-- Il telefono non manda chi risponde: lo prende la tabella dal token, come il diario. La regola per riga resta la
-- stessa (utente_id = auth.uid() e questionario_beta_per_me()), quindi non si risponde a nome di altri.
alter table public.questionario_beta alter column utente_id set default auth.uid();
