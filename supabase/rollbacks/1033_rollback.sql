-- Reversa de 1033_facturas_equipo.sql: quita las tablas de Facturas del equipo y sus permisos. Los movimientos que ya entraron
-- al libro se quedan (son movimientos normales); los PDF de `fin-comprobantes/facturas-equipo/` hay que borrarlos aparte.

delete from permisos_persona where modulo in ('facturas-equipo', 'revisar-facturas');
drop table if exists fac_facturas;
drop table if exists fac_suscripciones;
drop table if exists fac_correos_vistos;
drop table if exists fac_gmail;

notify pgrst, 'reload schema';
