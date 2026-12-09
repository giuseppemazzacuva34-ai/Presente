-- #3 spec v1.5 DEFINITIVA (D146 A, 22/11) punto 2: filtri «da / a» solo 18–60 (database e telefono).
-- I valori vecchi fuori fascia (es. 99) si riportano dentro: sotto 18 → 18, sopra 60 → 60. L'ordine da ≤ a resta vero
-- perché lo stesso riporto si applica a entrambi. Nessuna riga si cancella. I filtri non escono mai dal server.
update public.filtri
   set eta_min = least(greatest(eta_min, 18), 60),
       eta_max = least(greatest(eta_max, 18), 60)
 where eta_min not between 18 and 60 or eta_max not between 18 and 60;

alter table public.filtri drop constraint if exists filtri_eta_min_check;
alter table public.filtri drop constraint if exists filtri_eta_max_check;
alter table public.filtri add constraint filtri_eta_min_check check (eta_min between 18 and 60);
alter table public.filtri add constraint filtri_eta_max_check check (eta_max between 18 and 60);
