-- Compras: se quita la etapa «06 - Llegada a Puerto» sola (28 nov 2026, pedido de Hernán). Quedan «06 - Llegada a Puerto - Lote 1/2/3».
--
-- 1) Las compras que están en «06 - Llegada a Puerto» (`arribo_mercancia`) pasan a «06 - Llegada a Puerto - Lote 1» (`llegada_puerto_lote_1`).
--    Conservan desde cuándo están en el puerto (`etapa_desde`, que el disparador de 0270 pondría en «ahora»), y su Actividad lo dice con un
--    evento del sistema justo después de su llegada a puerto, para que «Tiempo en cada etapa» les siga contando los mismos días.
--    No se manda ningún aviso: Logística ya lo recibió cuando llegaron.
-- 2) La etapa deja de ser válida en la tabla, para que no vuelva a usarse. El historial (wms_compra_eventos) no se toca.
--
-- Se puede correr más de una vez.

-- 1) Mover a Lote 1, guardando desde cuándo estaban en el puerto.
drop table if exists _mover_lote_1;
create temp table _mover_lote_1 as
select id, coalesce(etapa_desde, now()) as desde from wms_compras where etapa = 'arribo_mercancia';

update wms_compras c set etapa = 'llegada_puerto_lote_1'
from _mover_lote_1 m where c.id = m.id;

-- Este update no toca `etapa`, así que el disparador no vuelve a poner «ahora».
update wms_compras c set etapa_desde = m.desde
from _mover_lote_1 m where c.id = m.id;

insert into wms_compra_eventos (compra_id, campo, valor_antes, valor_despues, ocurrido_en, autor, origen)
select id, 'etapa', 'arribo_mercancia', 'llegada_puerto_lote_1', desde + interval '1 second',
       'Sistema (se quitó la etapa «06 - Llegada a Puerto», 28 nov 2026)', 'sistema'
from _mover_lote_1
on conflict do nothing;

drop table if exists _mover_lote_1;

-- 2) Las etapas válidas, sin `arribo_mercancia`.
alter table wms_compras drop constraint if exists wms_compras_etapa_check;
alter table wms_compras add constraint wms_compras_etapa_check check (
  etapa in (
    'backlog', 'solicitud_local', 'solicitud_internacional', 'cotizar', 'enviado_cotizacion', 'cotizado',
    'evaluacion_proveedor', 'solicitud_proveedor', 'compra_pago', 'produccion', 'tracking',
    'aviso_logistica', 'llegada_puerto_lote_1', 'llegada_puerto_lote_2', 'llegada_puerto_lote_3',
    'en_bodega', 'completado', 'descartado'
  )
);

notify pgrst, 'reload schema';

-- Revisión: ninguna compra en «06 - Llegada a Puerto» y cuántas quedaron en Lote 1.
select case when (select count(*) from wms_compras where etapa = 'arribo_mercancia') = 0 then 'quedó' else 'falta' end as resultado,
       (select count(*) from wms_compras where etapa = 'llegada_puerto_lote_1') as en_lote_1;
