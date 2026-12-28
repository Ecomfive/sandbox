-- Mide las lecturas más pesadas SIN y CON la separación por espacio, en la base real y antes de encender. Solo lee: no guarda ni cambia ningún dato.
-- Usa dos roles: `service_role` (el de hoy) y `app_espacio` (el que se usará con MULTIESPACIO_ACTIVO=1). El permiso para cambiar de rol se da y se quita aquí mismo.
-- Ninguna lectura puede pasar de 8 segundos: es donde la base corta. Cada una se hace hasta dos veces por rol y cuenta la mejor. Tarda un minuto o menos: si se
-- pasa de 50 segundos, las que falten salen como «no alcanzó el tiempo».
set local statement_timeout = '170s';
set local lock_timeout = '5s';
grant app_espacio to current_user;
create temp table medida (orden int, lectura text, rol text, ms numeric, filas bigint, aviso text) on commit drop;

do $medir$
declare
  l record; r text; t0 timestamptz; v_ms numeric; v_mejor numeric; v_filas bigint; v_aviso text; v_quien text := current_user; v_inicio timestamptz := clock_timestamp();
  v_mes text := quote_literal(date_trunc('month', now())::date); v_hace6 text := quote_literal((date_trunc('month', now()) - interval '6 months')::date);
  v_fin text := quote_literal((date_trunc('month', now()) + interval '1 month - 1 day')::date);
  v_tiendas text := '(select array_agg(id) from fin_unidades)'; v_pais text := '(select id from paises where codigo = ''PA'')';
  v_dropi text := '(select id from plataformas where nombre = ''Dropi'')'; v_hace2 text := quote_literal((date_trunc('month', now()) - interval '2 months')::date);
begin
  for l in select * from (values
    (1, 'Ventas por tienda: 6 meses en dólares', format('select id, total from ven_ordenes_usd where periodo between %s and %s', v_hace6, v_mes)),
    (2, 'Ventas por tienda: costos de 6 meses', format('select * from ven_lineas_costo_todas where periodo between %s and %s', v_hace6, v_mes)),
    (3, 'Ventas por tienda: por día', format('select * from ven_ventas_diarias(%s, %s, null)', v_hace6, v_fin)),
    (4, 'Planificación: historia de 6 meses', format('select * from fin_plan_historia(%s, %s, null)', v_hace6, v_mes)),
    (5, 'Rentabilidad: por producto, 6 meses', format('select * from fin_ue_agrupado(%s, %s, null, ''producto'')', v_hace6, v_mes)),
    (6, 'Reportería: costos del mes', format('select ven_reporteria_costos(%s, %s)', v_tiendas, v_mes)),
    (7, 'Pedidos de tienda: 60 días', format('select ven_pedidos_periodo(%s, current_date - 60, current_date)', v_tiendas)),
    (8, 'Inventario vendido', 'select * from fin_inventario_vendido(90, ''PA'')'),
    (9, 'Cartera', 'select * from fin_cartera_al(null)'),
    (10, 'CRM: salud de dropshippers', format('select * from crm_salud_dropshippers(%s)', v_pais)),
    (11, 'CRM: órdenes contadas', 'select count(*) as n from crm_ordenes'),
    (12, 'Libro de movimientos: un año', 'select id, monto from fin_movimientos where periodo > current_date - 365'),
    (13, 'Dropi: resumen de 3 meses', format('select * from dropi_resumen_mensual(%s, %s, %s)', v_pais, v_hace2, v_mes)),
    (14, 'Dropi: pedidos del mes', format('select pedidos_dropi_resumen(%s, %s, %s, current_date)', v_pais, v_dropi, v_mes)),
    (15, 'Dropi: costos del mes', format('select * from dropi_costos_lineas_mes(%s, %s, current_date)', v_pais, v_mes)),
    (16, 'Dropi: guías del mes', format('select dropi_seguimiento_guias(%s, %s, current_date)', v_pais, v_mes)),
    (17, 'Conciliación: órdenes', 'select * from conc_ordenes_fuente')
  ) as x(orden, lectura, consulta) loop
    foreach r in array array['service_role', 'app_espacio'] loop
      v_mejor := null; v_aviso := null; v_filas := null;
      for i in 1..2 loop
        if clock_timestamp() - v_inicio > interval '50 seconds' then v_aviso := case when i = 1 then 'no alcanzó el tiempo' end; exit; end if;
        exit when i = 2 and clock_timestamp() - v_inicio > interval '20 seconds';
        begin
          perform set_config('app.espacio', case when r = 'app_espacio' then '00000000-0000-4000-8000-000000000001' else '' end, true);
          execute format('set local role %I', r);
          t0 := clock_timestamp();
          -- `count(x)` sobre la fila entera obliga a calcular todas las columnas.
          execute format('select count(*) from (select md5(x::text) from (%s) x offset 0) y', l.consulta) into v_filas;
          v_ms := extract(epoch from clock_timestamp() - t0) * 1000;
          v_mejor := least(coalesce(v_mejor, v_ms), v_ms);
          execute format('set local role %I', v_quien);
        exception when others then
          execute format('set local role %I', v_quien);
          v_aviso := left(sqlerrm, 120);
        end;
        exit when v_aviso is not null or v_ms > 8000;
      end loop;
      insert into medida values (l.orden, l.lectura, r, round(v_mejor), v_filas, v_aviso);
    end loop;
  end loop;
end $medir$;

revoke app_espacio from current_user;

select a.lectura, a.ms as hoy_ms, b.ms as separado_ms,
  case when a.aviso is not null or b.aviso is not null then coalesce(b.aviso, a.aviso)
    when a.filas is distinct from b.filas then 'NO trae lo mismo: ' || a.filas || ' / ' || b.filas
    when b.ms > 8000 then 'SE CORTARÍA' when b.ms > 4000 then 'lenta' else 'ok' end as resultado
from medida a join medida b using (orden) where a.rol = 'service_role' and b.rol = 'app_espacio' order by orden;
