-- #3 spec v1.5 DEFINITIVA (D146 A, 22/11) punto 1: si entra solo con 18–60 anni compiuti il giorno dell'iscrizione.
-- La data di nascita oltre i 60 anni non si salva (né alla creazione né quando si scrive la prima volta).
-- Chi è già iscritto e compie 61 anni resta: il controllo vale solo quando la data viene scritta, mai dopo.
-- Resto identico a 20261029140000_profilo.sql (data non modificabile, minorenni, data minima).
create or replace function public.controlla_profilo() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and old.data_nascita is not null and new.data_nascita is distinct from old.data_nascita then
    raise exception 'La data di nascita non si può modificare.' using errcode = 'check_violation';
  end if;
  if new.data_nascita is not null and new.data_nascita > (current_date - interval '18 years')::date then
    raise exception 'Presente è solo per maggiorenni.' using errcode = 'check_violation';
  end if;
  if new.data_nascita is not null and new.data_nascita < date '1920-01-01' then
    raise exception 'Data di nascita non valida.' using errcode = 'check_violation';
  end if;
  if new.data_nascita is not null and (tg_op = 'INSERT' or old.data_nascita is null)
     and new.data_nascita <= (current_date - interval '61 years')::date then
    raise exception 'Per ora Presente è per chi ha tra 18 e 60 anni.' using errcode = 'check_violation';
  end if;
  new.aggiornato_il := now();
  return new;
end $$;
