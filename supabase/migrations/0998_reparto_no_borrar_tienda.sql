-- Portal AF4 360°: la 0997 quitó la llave foránea fin_movimiento_reparto.unidad_id → fin_unidades (confundía a PostgREST)
-- y dejó un disparador que revisa que la tienda exista al guardar un reparto. Lo que la llave también hacía era impedir
-- borrar una tienda que tiene repartos: este disparador en fin_unidades lo vuelve a hacer, igual que antes (sin cascada).
-- Se puede correr dos veces. Reversa: supabase/rollbacks/0998_rollback.sql.

create or replace function fin_unidades_sin_repartos() returns trigger language plpgsql set search_path = public as $$
begin
  if exists (select 1 from fin_movimiento_reparto r where r.unidad_id = old.id) then
    raise exception 'La tienda % tiene movimientos del libro repartidos: quita esos repartos antes de borrarla.', old.id
      using errcode = '23503';
  end if;
  return old;
end; $$;

drop trigger if exists fin_unidades_sin_repartos on fin_unidades;
create trigger fin_unidades_sin_repartos before delete on fin_unidades
  for each row execute function fin_unidades_sin_repartos();

select count(*) as repartos_hoy from fin_movimiento_reparto;
