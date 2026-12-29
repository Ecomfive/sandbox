-- Operación › Despacho: «Servientrega recogió» (29 dic 2026, pedido de María José). Servientrega pasa entre 1:00 y 2:00 p. m.; al entregarle los paquetes,
-- Despacho marca juntas las guías pendientes y ahí baja el inventario físico. Lo que se quede sigue apartado para el día siguiente.

-- 1) En cada lectura de asignación a Servientrega: cuándo se lo llevaron y quién lo marcó.
alter table despacho_pistoleo add column if not exists recogido_en timestamptz;
alter table despacho_pistoleo add column if not exists recogido_por_nombre text;

-- 2) Las guías de días anteriores ya salieron: no quedan como pendientes (y no descuentan nada, porque son de antes de encender el WMS).
update despacho_pistoleo
  set recogido_en = leido_en, recogido_por_nombre = 'antes del botón'
  where tipo in ('asignacion_servientrega', 'asignacion_servientrega_cambio')
    and anulado_en is null and recogido_en is null
    and dia < (now() at time zone 'America/Panama')::date;

create index if not exists despacho_pistoleo_por_recoger on despacho_pistoleo (pais_id, leido_en)
  where recogido_en is null and anulado_en is null;

notify pgrst, 'reload schema';

-- Revisión: las dos columnas deben decir «sí».
select
  case when exists (select 1 from information_schema.columns where table_name = 'despacho_pistoleo' and column_name = 'recogido_en') then 'sí' else 'NO' end as recogido_en,
  case when exists (select 1 from information_schema.columns where table_name = 'despacho_pistoleo' and column_name = 'recogido_por_nombre') then 'sí' else 'NO' end as recogido_por,
  (select count(*) from despacho_pistoleo where tipo like 'asignacion_servientrega%' and recogido_en is null and anulado_en is null) as guias_por_recoger;
