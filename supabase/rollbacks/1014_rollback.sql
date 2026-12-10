-- Reversa de 1014 · Cambios y reembolsos en los dos sentidos. Sin la columna, la lectura vuelve a no traer los cambios de Monday de lo creado o cambiado
-- en el sistema. Los permisos de «Cambios y reembolsos» que dio a los asesores no se quitan solos (no se distinguen de los puestos a mano): se
-- quitan en Usuarios y roles.
alter table mon_postventa drop column if exists monday_valores;
notify pgrst, 'reload schema';
