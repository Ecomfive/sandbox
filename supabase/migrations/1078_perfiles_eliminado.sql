-- Eliminar una cuenta conservando su historial (23 dic 2026, pedido de Jhokser: «eliminar las cuentas… pero que no elimine la actividad, que se pueda seguir
-- sabiendo quién hizo cada cosa pasada»). Decenas de tablas guardan quién creó o cambió cada cosa con una llave a la cuenta, así que la base no deja
-- borrar a quien ya trabajó en el sistema («Database error deleting user»). En ese caso la cuenta se elimina por dentro: el perfil queda (con su nombre) pero
-- sin acceso, sin correo, fuera de las listas y sin poder reactivarse. Una cuenta sin historial se sigue borrando del todo.
alter table perfiles add column if not exists eliminado_en timestamptz;
alter table perfiles add column if not exists eliminado_por_nombre text;
alter table perfiles add column if not exists email_anterior text;
create index if not exists perfiles_eliminado_en on perfiles (eliminado_en) where eliminado_en is not null;
notify pgrst, 'reload schema';
