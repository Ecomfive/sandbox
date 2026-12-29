-- Reversa de la 1256: Cierres y Control de envíos vuelven a ir con el permiso de Envíos Delivery (el código anterior no mira este módulo).
delete from permisos_persona where modulo = 'despacho-ciudad-control';
delete from permisos_rol where modulo = 'despacho-ciudad-control';
notify pgrst, 'reload schema';
select 'revertida la 1256' as resultado;
