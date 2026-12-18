-- Reversa de la 1041: quita las marcas «Ya se compra como»; esos winners vuelven a salir como sin comprar. Las fichas no se tocan.
drop table if exists producto_comprado_como;
notify pgrst, 'reload schema';
