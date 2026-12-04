-- Reversa de 1000_effi_bodegas_dropshippers.sql.
alter table effi_publicaciones drop column if exists ventas_dropshippers_en;
alter table effi_publicaciones drop column if exists ventas_dropshippers;
alter table effi_publicaciones drop column if exists bodegas_dropshippers;
