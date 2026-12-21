-- Rendimiento y Jornada: más precisión al registrar la actividad (21 dic 2026, auditoría de la actividad de las asesoras, de la que depende su remuneración).
-- Cada minuto de `actividad_minutos` guarda ahora, además de la página y el dispositivo:
--   `uso_hace_seg`: cuántos segundos hacía del último mouse/teclado/desplazamiento cuando llegó el aviso. Con eso se mide el uso «estricto» (uso dentro del propio minuto), sin
--                   la tolerancia de 5 minutos con que se cuenta el minuto trabajado. Los minutos de antes quedan en null («sin dato»).
--   `latido_en`:    el instante exacto en que llegó el aviso (el minuto se redondea y pierde los segundos), para revisar cualquier minuto dudoso.
-- No cambia ninguna regla ni ningún minuto ya guardado. Solo servidor (RLS ya activado sin políticas). Se puede correr más de una vez.
-- Reversa: supabase/rollbacks/1059_rollback.sql

alter table actividad_minutos add column if not exists uso_hace_seg smallint check (uso_hace_seg is null or uso_hace_seg between 0 and 32767);
alter table actividad_minutos add column if not exists latido_en timestamptz;

notify pgrst, 'reload schema';

-- Revisión: debe decir QUEDÓ.
select case
  when (select count(*) from information_schema.columns where table_name = 'actividad_minutos' and column_name in ('uso_hace_seg', 'latido_en')) = 2
  then 'QUEDÓ: actividad_minutos guarda uso_hace_seg y latido_en'
  else 'REVISAR: faltan columnas en actividad_minutos'
end as resultado;
