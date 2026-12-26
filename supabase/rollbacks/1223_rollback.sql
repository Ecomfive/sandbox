-- Reversa de 1223: los totales vuelven a leer `ven_ordenes` (los colones de Costa Rica vuelven a sumar como dólares). No toca órdenes.
-- Va antes que la reversa de la 1222.
do $reversa$
declare n text; f record; v text;
begin
  for f in select oid from pg_proc where pronamespace = 'public'::regnamespace and prosrc like '%ven_ordenes_usd%' loop
    v := pg_get_functiondef(f.oid);
    v := replace(replace(replace(v, 'from ven_cod_saldo s join ven_ordenes_usd t on t.id = s.orden_id group by 1, 2', 'from ven_cod_saldo s group by 1, 2'),
      'sum(round(s.cobrado / t.tasa, 2))', 'sum(s.cobrado)'), 'sum(round(s.remitido / t.tasa, 2))', 'sum(s.remitido)');
    v := replace(v, 'l.precio / o.tasa * l.cantidad as valor', 'l.precio * l.cantidad as valor');
    execute regexp_replace(v, '\mven_ordenes_usd\M', 'ven_ordenes', 'g');
  end loop;
  foreach n in array array['ven_resumen_mensual', 'cli_ordenes_margen'] loop
    execute format('create or replace view public.%I with (security_invoker = true) as %s', n,
      regexp_replace(pg_get_viewdef(('public.' || n)::regclass), '\mven_ordenes_usd\M', 'ven_ordenes', 'g'));
  end loop;
end $reversa$;
drop view if exists ven_ordenes_usd;
drop function if exists fin_tasa_dia(text, date);
select * from fin_sincronizar_tiendas();
notify pgrst, 'reload schema';
