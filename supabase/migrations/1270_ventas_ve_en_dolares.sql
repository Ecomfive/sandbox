-- Oferta VE cobra en bolívares y Finanzas sumaba sus ventas como si fueran dólares (31 dic 2026): Planificación daba totales absurdos.
-- La empresa Venezuela lleva sus cuentas en dólares (1227) y por eso su moneda no servía para las ventas de la tienda.
--   · `fin_unidades.moneda_ventas`: la moneda en que cobra una tienda cuando no es la de su empresa. Vacía = la de la empresa (Panamá y Costa Rica siguen igual).
--   · `tipos_cambio` recibe la tasa oficial del Banco Central de Venezuela por fecha valor. La historia sale de ve.dolarapi.com (oficial), comparada con bcv.org.ve; desde ahora la agrega el cron de la tasa.
--   · Los montos de los pedidos no cambian: solo los totales en dólares.
-- Se puede correr de nuevo sin efecto. Reversa: supabase/rollbacks/1270_rollback.sql

alter table fin_unidades add column if not exists moneda_ventas text check (moneda_ventas ~ '^[A-Z]{3}$');
comment on column fin_unidades.moneda_ventas is 'Moneda en que cobra la tienda, si no es la de su empresa (Oferta VE: VED). Vacía = la de la empresa.';
update fin_unidades set moneda_ventas = 'VED' where nombre = 'OFERTA VE' and moneda_ventas is null;

insert into tipos_cambio (fecha, moneda, por_usd, fuente)
select v.fecha::date, 'VED', v.tasa, 'BCV (historial)'
from (values
  ('2026-08-25', 785.0693), ('2026-08-26', 787.5196), ('2026-08-27', 791.3248), ('2026-08-28', 791.6667), ('2026-08-31', 794.9917), ('2026-09-01', 798.326), ('2026-09-02', 801.1752),
  ('2026-09-03', 804.8109), ('2026-09-04', 807.3862), ('2026-09-07', 813.7361), ('2026-09-08', 814.6908), ('2026-09-09', 820.1018), ('2026-09-10', 827.7371), ('2026-09-11', 832.4883),
  ('2026-09-15', 842.2067), ('2026-09-16', 846.5131), ('2026-09-17', 847.4442), ('2026-09-18', 848.5458), ('2026-09-21', 849.564), ('2026-09-22', 852.4168), ('2026-09-23', 853.4993),
  ('2026-09-24', 854.4637), ('2026-09-25', 855.6625), ('2026-09-28', 857.0058), ('2026-09-29', 857.8876), ('2026-09-30', 859.0629), ('2026-10-01', 860.1753), ('2026-10-02', 866.5612),
  ('2026-10-05', 871.3689), ('2026-10-06', 872.3927), ('2026-10-07', 873.867), ('2026-10-08', 874.7321), ('2026-10-09', 875.6505), ('2026-10-13', 876.7976), ('2026-10-14', 877.9023),
  ('2026-10-15', 879.1225), ('2026-10-16', 880.1159), ('2026-10-19', 881.0664), ('2026-10-20', 881.8769), ('2026-10-21', 883.3963), ('2026-10-22', 884.7496), ('2026-10-23', 886.2271),
  ('2026-10-27', 887.302), ('2026-10-28', 888.1183), ('2026-10-29', 888.8909), ('2026-10-30', 889.2553), ('2026-11-02', 889.5754), ('2026-11-03', 891.1054), ('2026-11-04', 893.2173),
  ('2026-11-05', 894.8876), ('2026-11-06', 896.1225), ('2026-11-09', 897.5383), ('2026-11-10', 899.2705), ('2026-11-11', 901.6175), ('2026-11-12', 904.4485), ('2026-11-13', 911.6243),
  ('2026-11-16', 914.0218), ('2026-11-17', 915.7476), ('2026-11-18', 916.6477), ('2026-11-19', 917.7751), ('2026-11-20', 918.7662), ('2026-11-24', 919.8227), ('2026-11-25', 922.5637),
  ('2026-11-26', 924.3534), ('2026-11-27', 926.3592), ('2026-11-30', 928.5454), ('2026-12-01', 930.0032), ('2026-12-02', 932.0864), ('2026-12-03', 934.2954), ('2026-12-04', 935.4819),
  ('2026-12-07', 936.3518), ('2026-12-08', 936.9604), ('2026-12-09', 937.3539), ('2026-12-10', 938.4037), ('2026-12-11', 939.3233), ('2026-12-15', 939.5581), ('2026-12-16', 939.7554),
  ('2026-12-17', 939.9151), ('2026-12-18', 940.7704), ('2026-12-21', 947.4028), ('2026-12-22', 948.4638), ('2026-12-23', 948.9664), ('2026-12-28', 949.2226), ('2026-12-29', 950.0484),
  ('2026-12-30', 950.6469)
) v(fecha, tasa)
where exists (select 1 from fin_unidades where moneda_ventas = 'VED')
  and not exists (select 1 from tipos_cambio t where t.moneda = 'VED' and t.fecha = v.fecha::date);

-- Las que ya guardó el cron.
insert into tipos_cambio (fecha, moneda, por_usd, fuente)
select split_part(c.clave, '|', 2)::date, 'VED', (c.valor ->> 'usd')::numeric, 'bcv.org.ve'
from ven_config c
where c.clave ~ '^bcv_tasa\|\d{4}-\d{2}-\d{2}$' and (c.valor ->> 'usd')::numeric > 0
  and not exists (select 1 from tipos_cambio t where t.moneda = 'VED' and t.fecha = split_part(c.clave, '|', 2)::date);

do $cambio$
declare v_antes text; v_despues text;
begin
  v_antes := pg_get_viewdef('public.ven_ordenes_usd'::regclass);
  if v_antes !~ 'moneda_ventas' then
    v_despues := replace(v_antes, 'e.moneda', 'COALESCE(u.moneda_ventas, e.moneda)');
    if v_despues = v_antes then raise exception 'ven_ordenes_usd no usa la moneda de la empresa: revisar antes de seguir.'; end if;
    execute 'create or replace view public.ven_ordenes_usd with (security_invoker = true) as ' || v_despues;
  end if;

  v_antes := pg_get_functiondef('public.fin_sincronizar_tiendas()'::regprocedure);
  if v_antes !~ 'moneda_ventas' then
    v_despues := replace(v_antes, 'fin_tasa_hoy(e.moneda)', 'fin_tasa_hoy(coalesce(u.moneda_ventas, e.moneda))');
    if v_despues = v_antes then raise exception 'fin_sincronizar_tiendas no usa la moneda de la empresa: revisar antes de seguir.'; end if;
    execute v_despues;
  end if;
end $cambio$;

-- Corrige ya los meses guardados.
select * from fin_sincronizar_tiendas();

notify pgrst, 'reload schema';

-- Revisión: «quedo» debe decir «sí»; las ventas en dólares de Oferta VE, un número razonable.
select case when
    (select count(*) from fin_unidades where moneda_ventas = 'VED') = 1
    and pg_get_viewdef('public.ven_ordenes_usd'::regclass) ~ 'moneda_ventas'
    and not exists (select 1 from ven_ordenes_usd where total is null)
    and not exists (select 1 from ven_ordenes_usd d join ven_ordenes o on o.id = d.id where d.moneda_tienda = 'USD' and d.total <> o.total)
    and not exists (select 1 from ven_ordenes_usd where moneda_tienda = 'VED' and tasa < 100)
  then 'sí' else 'NO' end as quedo,
  (select count(*) from tipos_cambio where moneda = 'VED') as tasas_guardadas,
  (select count(*) from ven_ordenes_usd where moneda_tienda = 'VED') as pedidos_ve,
  (select coalesce(sum(total), 0) from ven_ordenes_usd where moneda_tienda = 'VED') as ventas_ve_en_dolares,
  (select coalesce(sum(total), 0) from ven_ordenes_usd where moneda_tienda <> 'VED') as resto_de_tiendas_en_dolares;
