-- Reversa de 1211: quita el permiso de autorizar y los dos roles nuevos (un rol con personas se queda, sin el permiso de autorizar).
delete from permisos_persona where modulo = 'tienda-reporteria-autorizar';
delete from permisos_rol where modulo = 'tienda-reporteria-autorizar';
delete from roles r where r.nombre in ('Seguimiento de tiendas', 'Conciliación de tiendas') and not exists (select 1 from perfiles p where p.rol_id = r.id);
notify pgrst, 'reload schema';
