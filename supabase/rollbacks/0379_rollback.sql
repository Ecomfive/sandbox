-- La 0379 corrige a la 0378 (quita uniones mal hechas y cambia cómo une `ven_completar_lineas`). No se vuelve a ese estado: para deshacer las dos, correr supabase/rollbacks/0378_rollback.sql,
-- que devuelve cada línea al producto que tenía antes y quita las funciones.
select 'usar 0378_rollback.sql' as reversa;
