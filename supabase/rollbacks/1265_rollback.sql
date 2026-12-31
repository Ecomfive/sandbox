-- Reversa de 1265. El tipo de aviso «banco» se queda en el check (quitarlo rompería los avisos guardados): esos avisos pasan a «tarea».
-- Los archivos del almacén `conc-correo` se borran desde Storage: SQL no puede vaciarlo.
update notificaciones_usuario set tipo = 'tarea' where tipo = 'banco';
delete from permisos_rol where modulo = 'bancos-control';
delete from permisos_persona where modulo = 'bancos-control';
delete from fin_config where clave in ('conc_avisos_bancos', 'conc_avisos_bancos_dia');
drop table if exists conc_correo_archivos;
drop table if exists conc_buzon;
notify pgrst, 'reload schema';
