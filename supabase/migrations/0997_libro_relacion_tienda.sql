-- 0997 · El libro de movimientos vuelve a leer la tienda de cada movimiento (2 dic 2026, María José: Movimientos y el
-- Estado de resultados salían en 0 en todos los meses).
--
-- La 0984 creó `fin_movimiento_reparto` con llave (movimiento_id, unidad_id) y una llave foránea a fin_movimientos y otra a
-- fin_unidades. PostgREST la toma como tabla puente: desde ahí ve DOS caminos de fin_movimientos a fin_unidades (la columna
-- unidad_id y el reparto) y rechaza toda consulta que pida `fin_unidades(...)` desde fin_movimientos («more than one
-- relationship was found», PGRST201). El sistema se quedaba sin filas sin mostrar el error: el Libro, el desglose del
-- EERR, el Panel, el Cierre y el libro del contador.
--
-- Se cambia la llave foránea de unidad_id por un disparador que hace la misma revisión: así deja de ser tabla puente y
-- queda un solo camino. Se puede correr dos veces. Reversa: supabase/rollbacks/0997_rollback.sql

do $$
declare
  r record;
begin
  for r in
    select c.conname
    from pg_constraint c
    join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
    where c.conrelid = 'fin_movimiento_reparto'::regclass and c.contype = 'f' and c.confrelid = 'fin_unidades'::regclass and a.attname = 'unidad_id'
  loop
    execute format('alter table fin_movimiento_reparto drop constraint %I', r.conname);
  end loop;
end $$;

create or replace function fin_movimiento_reparto_unidad_valida() returns trigger
language plpgsql
set search_path = public
as $$
begin
  if not exists (select 1 from fin_unidades u where u.id = new.unidad_id) then
    raise exception 'La tienda % no existe.', new.unidad_id using errcode = '23503';
  end if;
  return new;
end;
$$;

drop trigger if exists fin_movimiento_reparto_unidad_valida on fin_movimiento_reparto;
create trigger fin_movimiento_reparto_unidad_valida
  before insert or update of unidad_id on fin_movimiento_reparto
  for each row execute function fin_movimiento_reparto_unidad_valida();

notify pgrst, 'reload schema';

-- Revisión: 0 llaves foráneas de fin_movimiento_reparto a fin_unidades, y los movimientos de 2026 por mes.
select
  (select count(*) from pg_constraint c where c.conrelid = 'fin_movimiento_reparto'::regclass and c.contype = 'f' and c.confrelid = 'fin_unidades'::regclass) as fk_a_tiendas,
  m.periodo, count(*) as movimientos, round(sum(m.monto), 2) as monto
from fin_movimientos m
where m.periodo >= '2026-01-01'
group by m.periodo
order by m.periodo;
