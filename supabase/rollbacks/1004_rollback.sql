-- Reversa de 1004_droplatam.sql: se olvida lo leído de Droplatam en sus tablas (productos, dropshippers y ventas diarias) y el módulo deja de tener permisos.
-- La plataforma «Droplatam» queda, con los pedidos, la cartera y los retiros ya leídos (se ven y se borran por plataforma).
delete from plataforma_ventas_diarias where plataforma = 'droplatam';
alter table plataforma_ventas_diarias drop constraint if exists plataforma_ventas_diarias_plataforma_check;
alter table plataforma_ventas_diarias add constraint plataforma_ventas_diarias_plataforma_check check (plataforma in ('effi', 'drop', 'dunamixfy'));
drop table if exists droplatam_vendedores;
drop table if exists droplatam_publicaciones;
delete from permisos_rol where modulo = 'publicaciones-droplatam';
delete from staging_ordenes_dropi where cuenta_extraccion_id in (select c.id from cuentas_extraccion c join plataformas pl on pl.id = c.plataforma_id where pl.nombre = 'Droplatam');
delete from cuentas_extraccion where plataforma_id in (select id from plataformas where nombre = 'Droplatam');
delete from pais_plataformas where plataforma_id in (select id from plataformas where nombre = 'Droplatam');
-- La bodega Droplatam de México se quita solo si no tiene stock ni movimientos.
delete from wms_bodegas b using paises pa where pa.id = b.pais_id and pa.codigo = 'MX' and b.codigo = 'droplatam' and not exists (select 1 from wms_stock s where s.bodega_id = b.id) and not exists (select 1 from wms_movimientos m where m.bodega_id = b.id);
notify pgrst, 'reload schema';
