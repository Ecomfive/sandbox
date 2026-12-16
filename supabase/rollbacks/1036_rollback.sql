-- Reversa de la 1036: quita las cuentas entre tiendas. Los movimientos del libro de las transferencias se quedan.
drop table if exists fin_tiendas_cuentas;
delete from fin_tipos t where t.nombre in ('Transferencia entre tiendas enviada', 'Transferencia entre tiendas recibida')
  and not exists (select 1 from fin_movimientos m where m.tipo_id = t.id);
notify pgrst, 'reload schema';
