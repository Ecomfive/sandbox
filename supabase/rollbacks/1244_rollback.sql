-- Reversa de la 1244 (Cómo pagar y MiPOS por repartidor). Sin la tabla, la app usa las cuentas de siempre; sin la columna, MiPOS le sale a todos (como antes).
drop table if exists despacho_como_pagar;
alter table despacho_deliverys drop column if exists usa_mipos;
notify pgrst, 'reload schema';
