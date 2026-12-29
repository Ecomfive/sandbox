-- Reversa de 1250_servientrega_recogio.sql: quita la marca de recogida de Servientrega.
drop index if exists despacho_pistoleo_por_recoger;
alter table despacho_pistoleo drop column if exists recogido_en;
alter table despacho_pistoleo drop column if exists recogido_por_nombre;
notify pgrst, 'reload schema';
