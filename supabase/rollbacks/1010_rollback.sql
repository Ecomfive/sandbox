-- Reversa de 1010: vuelve a la regla de la 1007 (solo Finanzas PA, MX y CR). Lo que tenga otra opción queda sin asignar.
alter table wms_compras drop constraint if exists wms_compras_pago1_quien_check;
alter table wms_compras drop constraint if exists wms_compras_pago2_quien_check;
update wms_compras set pago1_quien = null where pago1_quien is not null and pago1_quien not in ('finanzas_pa', 'finanzas_mx', 'finanzas_cr');
update wms_compras set pago2_quien = null where pago2_quien is not null and pago2_quien not in ('finanzas_pa', 'finanzas_mx', 'finanzas_cr');
alter table wms_compras add constraint wms_compras_pago1_quien_check check (pago1_quien is null or pago1_quien in ('finanzas_pa', 'finanzas_mx', 'finanzas_cr'));
alter table wms_compras add constraint wms_compras_pago2_quien_check check (pago2_quien is null or pago2_quien in ('finanzas_pa', 'finanzas_mx', 'finanzas_cr'));
notify pgrst, 'reload schema';
