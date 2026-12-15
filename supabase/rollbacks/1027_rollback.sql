-- Reversa de 1027_rendimiento_beatriz.sql: le quita a Beatriz el permiso propio de Rendimiento.
delete from permisos_persona where modulo = 'rendimiento' and perfil_id in (select id from perfiles where nombre ilike 'Beatriz%');
notify pgrst, 'reload schema';
