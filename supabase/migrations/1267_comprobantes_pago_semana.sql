-- Comprobantes del pago semanal de cada delivery (31 dic 2026, pedido de María José): Despacho o María José suben la foto o el PDF del pago en Control de
-- envíos y el delivery lo ve en «Mis pagos», en esa semana, junto a su resumen y su recibo. Los archivos van al almacén privado `despacho-comprobantes`,
-- que ya existe; aquí solo queda la lista: [{ruta, nombre, por, en}].
-- La tienda de cada propina y de cada ajuste va dentro de `ajustes` (jsonb): no necesita columna.
-- Solo agrega una columna a `despacho_semanas`, que ya está protegida por espacio: no hace falta `espacio_proteger`.
-- Se puede correr más de una vez. Reversa: supabase/rollbacks/1267_rollback.sql
alter table despacho_semanas add column if not exists comprobantes_pago jsonb not null default '[]'::jsonb;

notify pgrst, 'reload schema';

-- Revisión: debe decir «sí».
select 'comprobantes del pago semanal' as que,
  case when exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'despacho_semanas' and column_name = 'comprobantes_pago') then 'sí' else 'NO' end as quedo;
