-- Reversa de la 1245 (tarifa fuera de ruta y aprobación de fallidos). Se pierden las tarifas fuera de ruta guardadas y las decisiones sobre los fallidos.
alter table mon_despachos drop constraint if exists mon_despachos_fallido_revision_check;
alter table mon_despachos drop column if exists fallido_revisado_en;
alter table mon_despachos drop column if exists fallido_revisado_por_nombre;
alter table mon_despachos drop column if exists fallido_revisado_por;
alter table mon_despachos drop column if exists fallido_revision_motivo;
alter table mon_despachos drop column if exists fallido_revision;
alter table despacho_deliverys drop column if exists tarifa_fuera_ruta;
notify pgrst, 'reload schema';
select 'revertida la 1245' as resultado;
