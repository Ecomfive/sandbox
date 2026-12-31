-- Reversa de la 1271: Cuentas de repartidores vuelve a ser solo de administradores (el código anterior no mira estos módulos), Deimibel queda con las
-- fichas que tenía y Gilberto Parra vuelve a estar activo.
delete from permisos_persona where modulo in ('despacho-ciudad-cuentas', 'despacho-ciudad-cobro');
delete from permisos_rol where modulo in ('despacho-ciudad-cuentas', 'despacho-ciudad-cobro');
update despacho_deliverys
set couriers = array(select n from unnest(couriers) as n where n not in ('DEIMIBEL ZONA 1 Y 2', 'DEIMIBEL ZONA 4', 'DEIMIBEL CHORRERA', 'DEIMIBEL ARRAIJÁN')), actualizado_en = now()
where 'DEIMIBEL CIUDAD' = any (couriers);
update despacho_deliverys set activo = true, actualizado_en = now() where 'GILBERTO PARRA' = any (couriers);
notify pgrst, 'reload schema';
select 'revertida la 1271' as resultado;
