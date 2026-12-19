-- Reversa de 1054_dropi_cierre_solo_su_mes.sql. PRIMERO vuelve a correr las funciones `dropi_cierre_previo` y `dropi_cerrar_mes` de supabase/migrations/1052_dropi_cierre_de_mes.sql
-- (regla vieja, que arrastra los meses anteriores sin cerrar) y DESPUÉS borra la función auxiliar:
drop function if exists dropi_fecha_entra_al_cierre(uuid, date, date);
notify pgrst, 'reload schema';
