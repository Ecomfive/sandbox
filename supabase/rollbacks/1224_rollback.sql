-- Reversa de 1224: vuelve a buscar el costo línea por línea. El índice se queda (no estorba); para quitarlo: drop index skus_maestros_codigo_mayusculas.
do $$
declare
  d text;
begin
  d := pg_get_functiondef('fin_ue_lineas(date,date,uuid[])'::regprocedure);
  d := replace(d, 'left join hoja h on h.orden_id = vl.orden_id and h.linea = vl.linea', 'left join lateral (select fin_costo_hoja_en(fin_producto_de_linea(vl.sku_maestro_id, vl.sku), o.fecha) as costo) h on true');
  d := regexp_replace(d, 'hoja as materialized \(\s*select \* from fin_costos_hoja_de_lineas\([^;]*?p_unidades\)\s*\),\s*', '');
  execute d;
  execute regexp_replace(pg_get_functiondef('fin_costos_desde_ordenes()'::regprocedure), '\mven_lineas_costo_todas\M', 'ven_lineas_costo', 'g');
  execute 'create or replace view ven_resumen_mensual with (security_invoker = true) as ' || regexp_replace(pg_get_viewdef('ven_resumen_mensual'::regclass), '\mven_lineas_costo_todas\M', 'ven_lineas_costo', 'g');
end $$;
drop view if exists ven_lineas_costo_todas;
drop function if exists fin_costos_hoja_de_lineas(date, date, uuid[]);
notify pgrst, 'reload schema';
