-- Envíos Delivery › Reprogramados y «Recibido en bodega» (29 dic 2026, pedido de María José, puntos 1 a 3):
-- 1. «Recibido en bodega»: Despacho marca el paquete que le devolvió el delivery (Fallido o Por devolver a bodega). El estado no cambia; el inventario
--    deja de contarlo como salido (lo lee el WMS) y desde ahí puede volver a salir desde Reprogramados.
-- 2. El motivo con que volvió (Reprogramó, Fuera de mi ruta, No responde…), quién lo reprogramó, el horario y, en un fuera de ruta, quién lo lleva.
-- 3. `salida_de`: la fila nueva que crea «Sacar a ruta» apunta a la fila reprogramada (así se ve en Realizados con quién salió y cómo terminó).
-- Sin tablas nuevas: solo columnas en `mon_despachos` (ya protegida por espacio). La lectura de Monday no toca estas columnas.
-- Se puede correr más de una vez.
-- Reversa: supabase/rollbacks/1251_rollback.sql

alter table mon_despachos add column if not exists recibido_bodega_en timestamptz;
alter table mon_despachos add column if not exists recibido_bodega_por uuid;
alter table mon_despachos add column if not exists recibido_bodega_por_nombre text;
alter table mon_despachos add column if not exists motivo_devolver text;
alter table mon_despachos add column if not exists reprogramado_por_nombre text;
alter table mon_despachos add column if not exists reprogramado_horario text;
alter table mon_despachos add column if not exists reprogramado_courier text;
alter table mon_despachos add column if not exists salida_de text;

-- Lo que lee Reprogramados: las filas por devolver con fecha nueva o fuera de ruta, sin archivar.
create index if not exists mon_despachos_reprogramados_idx on mon_despachos (reprogramado_para)
  where archivado_en is null and (reprogramado_para is not null or motivo_devolver is not null);
create index if not exists mon_despachos_salida_de_idx on mon_despachos (salida_de) where salida_de is not null;

notify pgrst, 'reload schema';

select 'quedó: Reprogramados y Recibido en bodega' as resultado,
  (select count(*) from information_schema.columns where table_name = 'mon_despachos'
     and column_name in ('recibido_bodega_en', 'recibido_bodega_por', 'recibido_bodega_por_nombre', 'motivo_devolver', 'reprogramado_por_nombre', 'reprogramado_horario', 'reprogramado_courier', 'salida_de')) as columnas_nuevas_8,
  (select count(*) from pg_indexes where indexname in ('mon_despachos_reprogramados_idx', 'mon_despachos_salida_de_idx')) as indices_2,
  (select count(*) from mon_despachos where archivado_en is null and reprogramado_para is not null and estado = 'POSPUESTO') as reprogramados_de_la_app;
