-- Reversa de 1226: quita los comprobantes de los movimientos del grupo (se pierde qué archivo es de cada uno; los archivos siguen en el bucket).
alter table fin_grupo_movimientos drop constraint if exists fin_grupo_mov_comprobantes_lista;
alter table fin_grupo_movimientos drop column if exists comprobantes;
notify pgrst, 'reload schema';
