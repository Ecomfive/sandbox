-- Reversa de 1023: quita la tienda de cada lado de los préstamos del grupo (la deuda entre empresas no cambia).
alter table fin_grupo_movimientos drop column if exists acreedor_unidad_id;
alter table fin_grupo_movimientos drop column if exists deudor_unidad_id;
notify pgrst, 'reload schema';
