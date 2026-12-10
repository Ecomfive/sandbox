-- Cambios y reembolsos › en Monday (10 dic 2026, pedido de Jhokser: lo que se crea en el sistema no salía en el tablero «CAMBIOS Y REEMBOLSOS PANAMA»).
-- Una solicitud creada en el sistema (item_id «S…») se manda a Monday y guarda aquí el ítem que le quedó allá: desde ahí sus cambios van a ese ítem y
-- la lectura de Monday no lo vuelve a traer como otra solicitud. `monday_intento_en` evita que dos procesos la creen dos veces; `monday_error` dice por
-- qué no ha podido salir. Al correrla, las solicitudes del sistema sin archivar que nunca salieron se mandan solas en la siguiente lectura de Monday.
--
-- Se puede correr de nuevo sin efecto. Reversa: supabase/rollbacks/1013_rollback.sql

alter table mon_postventa add column if not exists monday_id text check (monday_id is null or monday_id ~ '^[0-9]{1,20}$');
alter table mon_postventa add column if not exists monday_intento_en timestamptz;
alter table mon_postventa add column if not exists monday_error text check (monday_error is null or length(monday_error) <= 300);

create unique index if not exists mon_postventa_monday_id on mon_postventa (monday_id) where monday_id is not null;

notify pgrst, 'reload schema';
