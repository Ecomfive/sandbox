-- Reversa de 1258_tuwinner_comprado_marcado.sql (se pierde lo marcado a mano con «Ya lo compramos»).
alter table tuwinner_productos drop column if exists comprado_marcado;
notify pgrst, 'reload schema';
