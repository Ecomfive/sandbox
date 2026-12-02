-- Reversa de la 0997: vuelve la llave foránea (y con ella el problema de las consultas del libro).
drop trigger if exists fin_movimiento_reparto_unidad_valida on fin_movimiento_reparto;
drop function if exists fin_movimiento_reparto_unidad_valida();
alter table fin_movimiento_reparto drop constraint if exists fin_movimiento_reparto_unidad_id_fkey;
alter table fin_movimiento_reparto add constraint fin_movimiento_reparto_unidad_id_fkey foreign key (unidad_id) references fin_unidades(id);
notify pgrst, 'reload schema';
