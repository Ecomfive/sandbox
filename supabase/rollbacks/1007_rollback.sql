-- Reversa de 1007: vuelve a las opciones de la 1005. «finanzas_pa» vuelve a «finanzas»; lo de MX y CR queda sin asignar (antes no existía).
alter table wms_compras drop constraint if exists wms_compras_pago1_quien_check;
alter table wms_compras drop constraint if exists wms_compras_pago2_quien_check;
update wms_compras set pago1_quien = case when pago1_quien = 'finanzas_pa' then 'finanzas' else null end where pago1_quien is not null;
update wms_compras set pago2_quien = case when pago2_quien = 'finanzas_pa' then 'finanzas' else null end where pago2_quien is not null;
alter table wms_compras add constraint wms_compras_pago1_quien_check
  check (pago1_quien is null or pago1_quien in ('finanzas', 'deuda_pais', 'tarjeta', 'financiamiento', 'otro'));
alter table wms_compras add constraint wms_compras_pago2_quien_check
  check (pago2_quien is null or pago2_quien in ('finanzas', 'deuda_pais', 'tarjeta', 'financiamiento', 'otro'));
drop index if exists wms_compras_pago1_quien;
drop index if exists wms_compras_pago2_quien;
create index if not exists wms_compras_pago1_finanzas on wms_compras (id) where pago1_quien = 'finanzas';
create index if not exists wms_compras_pago2_finanzas on wms_compras (id) where pago2_quien = 'finanzas';
notify pgrst, 'reload schema';
