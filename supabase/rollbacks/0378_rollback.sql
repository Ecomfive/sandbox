-- Reversa de 0378: cada línea vuelve al producto que tenía antes de correrla (las líneas que el Excel haya reescrito después con otro número de línea quedan como estén) y se quitan las funciones.
update ven_orden_lineas l set sku_maestro_id = a.sku_maestro_id
from ven_orden_lineas_antes_0378 a
where l.orden_id = a.orden_id and l.linea = a.linea and l.sku_maestro_id is distinct from a.sku_maestro_id;

drop function if exists ven_completar_lineas(uuid[]);
drop function if exists ven_packs_de_dos();
drop index if exists ven_orden_lineas_sku_texto;
drop index if exists ven_orden_lineas_nombre_texto;
drop table if exists ven_orden_lineas_antes_0378;

notify pgrst, 'reload schema';
