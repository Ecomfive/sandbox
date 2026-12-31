-- Reversa de 1275: quita el permiso de cuentas de los deliverys (vuelven a ser solo de administradores).
delete from permisos_persona where modulo = 'despacho-ciudad-cuentas';
delete from permisos_rol where modulo = 'despacho-ciudad-cuentas';
notify pgrst, 'reload schema';
select 'reversa 1275' as resultado, (select count(*) from permisos_persona where modulo = 'despacho-ciudad-cuentas') as quedan_0;
