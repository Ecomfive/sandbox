-- «Entregado» en Shopify solo (28 nov 2026, pedido de Hernán por lo que vio Beatriz: pedidos ya entregados seguían «en ruta» en Shopify). Cuando el
-- sistema da un pedido de tienda por entregado porque Servientrega (SISCORE) o Monday lo registraron, la carga programada (cada 30 minutos) lo marca
-- como entregado en Shopify. Aquí queda cuándo se marcó o por qué no se pudo (no preparado en Shopify, sin permiso…). Solo pedidos entregados desde el
-- 24 nov 2026. Reversa: supabase/rollbacks/0373_rollback.sql. Se puede correr dos veces.

alter table ven_ordenes add column if not exists shopify_entregado_en timestamptz;
alter table ven_ordenes add column if not exists shopify_entregado_motivo text;
alter table ven_ordenes add column if not exists shopify_entregado_intento_en timestamptz;

comment on column ven_ordenes.shopify_entregado_en is 'Cuándo el sistema marcó el pedido como entregado en Shopify (Servientrega o Monday registraron la entrega).';
comment on column ven_ordenes.shopify_entregado_motivo is 'Por qué no se pudo marcar entregado en Shopify (se reintenta cada 3 horas).';

-- Los entregados por marcar, rápido de encontrar.
create index if not exists ven_ordenes_por_marcar_entregado on ven_ordenes (entregada_en desc) where estado_entrega = 'entregada' and shopify_entregado_en is null;

notify pgrst, 'reload schema';

-- Revisión: deben salir las 3 columnas.
select column_name from information_schema.columns where table_name = 'ven_ordenes' and column_name like 'shopify_entregado%' order by 1;
