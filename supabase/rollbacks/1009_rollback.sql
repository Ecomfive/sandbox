-- Reversa de 1009: las órdenes pagadas siguen marcadas, pero pierden a qué pago y comprobante pertenecen.
-- Los archivos de «wms-compras/pagos-finanzas/» quedan en el almacenamiento: bórralos a mano si hace falta.
drop index if exists compras_pagos_finanzas_comprobante;
alter table compras_pagos_finanzas drop column if exists comprobante_id;
drop table if exists compras_pagos_comprobantes;
notify pgrst, 'reload schema';
