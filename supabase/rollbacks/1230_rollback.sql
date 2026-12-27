-- Reversa de 1230: quita las tablas de Cobros de tiendas, las columnas nuevas de los cobros y el permiso. Lo ya acreditado en los pedidos y en Shopify NO se
-- deshace, y las líneas del banco conciliadas desde esa pantalla vuelven a «pendiente». La cuenta de MiPOS se queda si ya tiene líneas.
update conc_lineas set estado = 'pendiente', conciliada_en = null, conciliada_por = null
where id in (select linea_id from cob_lineas where estado in ('conciliado', 'otro_ingreso'));
drop function if exists cob_desconciliar(uuid, text, text[], uuid, text);
drop function if exists cob_anotar_sueltos(jsonb);
drop function if exists cob_anotar_por_revisar(jsonb);
drop function if exists cob_agregar_pedidos(uuid, jsonb);
drop function if exists cob_guardar_linea(uuid, jsonb, boolean);
drop function if exists cob_poner_pedidos(uuid, jsonb, text, text);
drop function if exists cob_deuda_de_linea(uuid, uuid[], uuid, jsonb, uuid, text);
drop function if exists cob_linea_libre(uuid, boolean);
drop table if exists cob_pedidos;
drop table if exists cob_comprobantes;
drop table if exists cob_lineas;
alter table conc_fuentes_cobro drop column if exists cruce_motivo;
alter table conc_fuentes_cobro drop column if exists linea_id;
alter table conc_fuentes_cobro drop column if exists repetida_en;
alter table conc_fuentes_cobro drop column if exists informe_fecha;
alter table conc_fuentes_cobro drop column if exists informe;
alter table conc_fuentes_cobro drop column if exists enlace;
alter table conc_fuentes_cobro drop column if exists comentario;
alter table conc_fuentes_cobro drop column if exists ultimos4;
alter table conc_fuentes_cobro drop column if exists hora;
delete from permisos_persona where modulo = 'cobros-tiendas';
delete from permisos_rol where modulo = 'cobros-tiendas';
delete from fin_cuentas c where c.nombre = 'BAC OCEANS MIPOS' and not exists (select 1 from conc_lineas l where l.cuenta_id = c.id) and not exists (select 1 from fin_movimientos m where m.cuenta_id = c.id);
notify pgrst, 'reload schema';
