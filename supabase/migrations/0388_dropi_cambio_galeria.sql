-- Cambiar las fotos de una publicación de Dropi desde su ficha (3 dic 2026) no se podía guardar (4 dic 2026: «No se pudo dejar el cambio para Dropi»): un
-- cambio que solo deja la galería como se pidió (quitar, ordenar, cambiar la principal) va en `datos.galeria`, sin nombre, precio, descripción ni fotos por
-- sumar, y la regla de la cola (`dropi_cambios_pendientes_algo_check`, la última en la 0254) exigía alguno de esos. Ahora también vale un cambio con `datos`.
-- Se puede correr más de una vez. Reversa: supabase/rollbacks/0388_rollback.sql

alter table dropi_cambios_pendientes drop constraint if exists dropi_cambios_pendientes_algo_check;
alter table dropi_cambios_pendientes add constraint dropi_cambios_pendientes_algo_check
  check (tipo in ('republicar', 'apagar', 'archivar', 'crear', 'privatizar', 'stock', 'reserva') or nombre is not null or precio is not null or precio_sugerido is not null or descripcion is not null or fotos is not null or datos is not null);

notify pgrst, 'reload schema';

-- Revisión: debe decir «sí».
select case when pg_get_constraintdef(oid) like '%datos IS NOT NULL%' then 'sí' else 'NO' end as acepta_galeria
from pg_constraint
where conrelid = 'dropi_cambios_pendientes'::regclass and conname = 'dropi_cambios_pendientes_algo_check';
