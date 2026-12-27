-- Reversa de 1231: las dos llaves vuelven a ser únicas en toda la base. Si dos espacios ya tienen la misma clave, falla a propósito (no pierde nada).
alter table cob_comprobantes add constraint cob_comprobantes_clave_key unique (clave);
alter table cob_comprobantes drop constraint if exists cob_comprobantes_espacio_clave_key;
drop index if exists wms_diferencias_postventa_unico;
create unique index wms_diferencias_postventa_unico on wms_diferencias (postventa_item_id) where postventa_item_id is not null and anulado_en is null;
notify pgrst, 'reload schema';
