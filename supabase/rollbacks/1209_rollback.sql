-- Reversa de 1209_espacios_conexiones.sql. OJO: borra las claves que los espacios nuevos hayan guardado (las del Espacio 1 no están aquí).
drop table if exists espacio_tareas;
drop table if exists espacio_conexiones;
notify pgrst, 'reload schema';
