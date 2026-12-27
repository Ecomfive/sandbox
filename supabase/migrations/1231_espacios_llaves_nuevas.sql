-- Espacios de trabajo (27 dic 2026): dos llaves de tablas nuevas pasan a ser únicas POR ESPACIO, como las demás desde la 1207:
--   la clave de un comprobante de Cobros de tiendas (1230) y la solicitud que originó un reembolso sin retiro en Defectuosos (1210).
-- Con un solo espacio no cambia nada: no toca ni una fila. El servidor entiende las dos formas de la llave: da igual correrla antes o después de publicar.
-- Se puede repetir. Reversa: supabase/rollbacks/1231_rollback.sql
set local lock_timeout = '5s';

alter table cob_comprobantes drop constraint if exists cob_comprobantes_clave_key;
alter table cob_comprobantes drop constraint if exists cob_comprobantes_espacio_clave_key;
alter table cob_comprobantes add constraint cob_comprobantes_espacio_clave_key unique (workspace_id, clave);

drop index if exists wms_diferencias_postventa_unico;
create unique index wms_diferencias_postventa_unico on wms_diferencias (workspace_id, postventa_item_id) where postventa_item_id is not null and anulado_en is null;

notify pgrst, 'reload schema';

-- Revisión: deben salir 2 filas con «ok».
select 'comprobantes de cobros' as que, case when exists (select 1 from pg_constraint where conrelid = 'public.cob_comprobantes'::regclass and conname = 'cob_comprobantes_espacio_clave_key')
  and not exists (select 1 from pg_constraint where conrelid = 'public.cob_comprobantes'::regclass and conname = 'cob_comprobantes_clave_key') then 'ok' else 'FALTA' end as estado
union all
select 'reembolsos sin retiro', case when exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'wms_diferencias_postventa_unico' and indexdef like '%(workspace_id, postventa_item_id)%') then 'ok' else 'FALTA' end;
