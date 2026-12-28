-- Lo que sale de una talla se descuenta de la talla, también cuando la bodega se contó por talla y no se «repartió» (28 dic 2026, pedido de Hernán).
-- Medias de Compresión Dedos libres (#0116), bodega Oficina de Costa Rica: el 18 dic se crearon las tallas y se contaron en Levantamiento (S/M 500, XL 490). El producto seguía «pendiente de
-- repartir» por las 25 unidades de Panamá, y la 0297 solo anota una bodega como repartida cuando se usa «Repartir el stock». Por eso las remisiones REM-0036 y REM-0038 (300 de cada talla)
-- se restaron del stock general, que quedó en −600, mientras las tallas seguían en 500 y 490. El total (390) estaba bien; el stock por talla, no.
--   1. Cuando una variante recibe unidades (conteo, entrada o corrección hacia arriba) en una bodega donde el producto no tiene stock general, esa bodega queda como repartida.
--   2. Corrige las Medias en Oficina: pasa a cada talla lo que se descontó del general por ella (S/M 500 → 200, XL 490 → 190) y deja el general de esa bodega en 0. El total no cambia.
--      Las 25 unidades de Despacho Plaza 100 (Panamá) siguen sin repartir: nadie ha dicho de qué talla son.
-- Se puede correr de nuevo sin efecto. Reversa: supabase/rollbacks/1246_rollback.sql

create or replace function wms_reparto_bodega_por_variante() returns trigger
language plpgsql as $$
begin
  update skus_maestros p
  set reparto_bodegas_repartidas = array_append(p.reparto_bodegas_repartidas, new.bodega_id)
  from skus_maestros h
  where h.id = new.sku_maestro_id and p.id = h.padre_id and p.reparto_pendiente
    and not (new.bodega_id = any(p.reparto_bodegas_repartidas))
    -- Un reparto la anota siempre (0297); lo demás, solo si ahí no queda stock general.
    and (new.origen = 'reparto' or not exists (select 1 from wms_stock s where s.sku_maestro_id = p.id and s.bodega_id = new.bodega_id and s.fisico <> 0));
  return null;
end;
$$;

drop trigger if exists wms_movimientos_reparto_bodega on wms_movimientos;
create trigger wms_movimientos_reparto_bodega
  after insert on wms_movimientos
  for each row when (
    (new.origen = 'reparto' and new.tipo = 'entrada')
    or (new.origen <> 'reparto' and new.tipo in ('entrada', 'ajuste') and coalesce((new.cambios ->> 'fisico')::integer, 0) > 0)
  )
  execute function wms_reparto_bodega_por_variante();

do $$
declare
  v_padre uuid;
  v_bodega uuid;
  v_general integer;
  v_suma integer;
  v record;
begin
  select id into v_padre from skus_maestros where codigo = 'MEDIAS/COMPRESION/DEDOS' and numero = 116 and reparto_pendiente for update;
  select b.id into v_bodega from wms_bodegas b join paises p on p.id = b.pais_id where p.codigo = 'CR' and b.codigo = 'oficina' and b.tipo = 'propia';
  if v_padre is null or v_bodega is null then return; end if;
  if exists (select 1 from skus_maestros where id = v_padre and v_bodega = any(reparto_bodegas_repartidas)) then return; end if;
  select fisico into v_general from wms_stock where sku_maestro_id = v_padre and bodega_id = v_bodega for update;
  if coalesce(v_general, 0) >= 0 then return; end if;

  -- Lo que se descontó del general por cada talla lo dice la referencia del movimiento («… · de CÓDIGO»).
  select coalesce(sum((m.cambios ->> 'fisico')::integer), 0) into v_suma
  from wms_movimientos m join skus_maestros h on h.padre_id = v_padre and right(m.referencia, length(' · de ' || h.codigo)) = ' · de ' || h.codigo
  where m.sku_maestro_id = v_padre and m.bodega_id = v_bodega and m.cambios ? 'fisico';
  if v_suma <> v_general then
    raise exception 'El stock general de Oficina (%) no es lo que salió de las tallas (%): no se corrige nada.', v_general, v_suma;
  end if;

  for v in
    select h.id, sum((m.cambios ->> 'fisico')::integer)::integer as unidades
    from wms_movimientos m join skus_maestros h on h.padre_id = v_padre and right(m.referencia, length(' · de ' || h.codigo)) = ' · de ' || h.codigo
    where m.sku_maestro_id = v_padre and m.bodega_id = v_bodega and m.cambios ? 'fisico'
    group by h.id having sum((m.cambios ->> 'fisico')::integer) <> 0
  loop
    perform wms_registrar_movimiento(v.id, v_bodega, 'ajuste', v.unidades, null, 'reparto', 'Remisiones que se restaron del stock general', 'REM-0036 y REM-0038: la salida era de esta talla', null);
    perform wms_registrar_movimiento(v_padre, v_bodega, 'ajuste', -v.unidades, null, 'reparto', 'Remisiones que se restaron del stock general', 'REM-0036 y REM-0038: pasadas a su talla', null);
  end loop;
  update skus_maestros set reparto_bodegas_repartidas = array_append(reparto_bodegas_repartidas, v_bodega)
  where id = v_padre and reparto_pendiente and not (v_bodega = any(reparto_bodegas_repartidas));
end $$;

notify pgrst, 'reload schema';

select case when bool_and(coalesce(s.fisico, 0) = case k.codigo when 'MEDIAS/COMPRESION/DEDOS/SM' then 200 when 'MEDIAS/COMPRESION/DEDOS/XL' then 190 else 0 end) then 'sí, quedó: S/M 200, XL 190, general 0'
            else 'revisar: ' || string_agg(k.codigo || ' = ' || coalesce(s.fisico, 0), ', ') end as quedo_1246
from skus_maestros k
join wms_bodegas b on b.codigo = 'oficina' and b.tipo = 'propia' and b.pais_id = (select id from paises where codigo = 'CR')
left join wms_stock s on s.sku_maestro_id = k.id and s.bodega_id = b.id
where k.codigo in ('MEDIAS/COMPRESION/DEDOS', 'MEDIAS/COMPRESION/DEDOS/SM', 'MEDIAS/COMPRESION/DEDOS/XL');
