-- Reversa de 1078: quita las columnas. Las cuentas ya eliminadas por dentro conservan su correo anónimo (no se vuelve al original).
drop index if exists perfiles_eliminado_en;
alter table perfiles drop column if exists email_anterior;
alter table perfiles drop column if exists eliminado_por_nombre;
alter table perfiles drop column if exists eliminado_en;
notify pgrst, 'reload schema';
