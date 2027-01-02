-- Reversa de la 1270: las ventas de Oferta VE vuelven a contarse como dólares. Las tasas de Venezuela se quitan de `tipos_cambio` (siguen en `ven_config`).
do $cambio$
declare v text;
begin
  v := pg_get_viewdef('public.ven_ordenes_usd'::regclass);
  if v ~ 'moneda_ventas' then
    execute 'create or replace view public.ven_ordenes_usd with (security_invoker = true) as ' || replace(v, 'COALESCE(u.moneda_ventas, e.moneda)', 'e.moneda');
  end if;
  v := pg_get_functiondef('public.fin_sincronizar_tiendas()'::regprocedure);
  if v ~ 'moneda_ventas' then
    execute replace(v, 'fin_tasa_hoy(coalesce(u.moneda_ventas, e.moneda))', 'fin_tasa_hoy(e.moneda)');
  end if;
end $cambio$;
alter table fin_unidades drop column if exists moneda_ventas;
delete from fin_tipos_cambio_mes where moneda = 'VED' and origen = 'automatico';
delete from tipos_cambio where moneda = 'VED';
select * from fin_sincronizar_tiendas();
notify pgrst, 'reload schema';
select case when pg_get_viewdef('public.ven_ordenes_usd'::regclass) !~ 'moneda_ventas' then 'sí, se devolvió' else 'NO' end as quedo;
