-- 1031 (15 dic 2026): Selección de productos recibe candidatos de Análisis de competencia (productos de la competencia que no
-- tenemos), con su propio correlativo «CO-0001», igual que Tu Winner («TW-»). competencia_clave = «plataforma|id del producto»
-- para no mandar dos veces el mismo.

alter table wms_fuente_correlativos drop constraint if exists wms_fuente_correlativos_fuente_check;
alter table wms_fuente_correlativos
  add constraint wms_fuente_correlativos_fuente_check
  check (fuente in ('drop_killer', 'tu_winner', 'scraping_proveedores', 'manual', 'sugerencia_cliente', 'competencia'));

alter table wms_seleccion_productos drop constraint if exists wms_seleccion_productos_fuente_check;
alter table wms_seleccion_productos
  add constraint wms_seleccion_productos_fuente_check
  check (fuente in ('drop_killer', 'tu_winner', 'scraping_proveedores', 'manual', 'sugerencia_cliente', 'competencia'));

insert into wms_fuente_correlativos (fuente, prefijo) values ('competencia', 'CO') on conflict (fuente) do nothing;

alter table wms_seleccion_productos add column if not exists competencia_clave text;
create unique index if not exists wms_seleccion_productos_competencia_uidx on wms_seleccion_productos (competencia_clave) where competencia_clave is not null;

notify pgrst, 'reload schema';

select case
  when exists (select 1 from wms_fuente_correlativos where fuente = 'competencia')
   and exists (select 1 from information_schema.columns where table_name = 'wms_seleccion_productos' and column_name = 'competencia_clave')
  then '1031 lista: Selección recibe productos de la competencia (CO-)'
  else '1031 NO quedó: revisa el error de arriba'
end as resultado;
