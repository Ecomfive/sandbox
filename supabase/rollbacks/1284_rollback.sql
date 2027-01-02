-- Reversa de 1284: quita la fecha de llegada de las filas de despacho. Devoluciones vuelve a ordenarse por el id de Monday.
alter table mon_despachos drop column if exists llegada_en;
