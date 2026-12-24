-- Tu Winner: lo que dice la etiqueta de la foto (24 dic 2026, Hernán: comparar también la foto para los nombres en clave).
-- Un proveedor publica «ADNMX» y en el frasco dice «Batana Oil». La IA lee la foto una sola vez por foto (cron de Testing Lab) y aquí
-- queda lo leído: { url, marca, nombre, que_es, privada, leida_en }. Es una columna nueva en una tabla que ya existe. Se puede repetir.

alter table tuwinner_productos add column if not exists foto_leida jsonb;

notify pgrst, 'reload schema';

-- Revisión: `columna_ok` debe decir «true»; `ganadores` son las fotos que se van a leer.
select
  exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'tuwinner_productos' and column_name = 'foto_leida') as columna_ok,
  (select count(*) from tuwinner_productos where ganador) as ganadores;
