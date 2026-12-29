-- Tu Winner › «Ya lo compramos» (29 dic 2026, Hernán: un botón para marcar a mano los que ya tenemos y que queden en verde como «Ya comprado»).
-- Guarda quién lo marcó y cuándo: { por, por_id, en }; vacío = sin marcar. La lectura de Tu Winner no toca esta columna.
-- Es una columna nueva en una tabla que ya existe (sin tablas nuevas). Se puede repetir. Reversa: supabase/rollbacks/1258_rollback.sql

alter table tuwinner_productos add column if not exists comprado_marcado jsonb;

notify pgrst, 'reload schema';

-- Revisión: `columna_ok` debe decir «true».
select
  exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'tuwinner_productos' and column_name = 'comprado_marcado') as columna_ok,
  (select count(*) from tuwinner_productos where ganador) as ganadores;
