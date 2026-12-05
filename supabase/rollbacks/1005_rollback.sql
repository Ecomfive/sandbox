-- Reversa de 1005 (Quién lo paga y Pagos asignados a Finanzas). Borra lo que María José marcó pagado y las asignaciones.
drop table if exists compras_pagos_finanzas;
drop index if exists wms_compras_pago1_finanzas;
drop index if exists wms_compras_pago2_finanzas;
alter table wms_compras drop constraint if exists wms_compras_pago1_quien_check;
alter table wms_compras drop constraint if exists wms_compras_pago2_quien_check;
alter table wms_compras drop column if exists pago1_quien;
alter table wms_compras drop column if exists pago2_quien;
notify pgrst, 'reload schema';
