-- 1276 · App del delivery › «El cliente pagó por adelantado» (31 dic 2026, pedido de María José). Reversa: supabase/rollbacks/1276_rollback.sql.
-- Se puede correr dos veces. QUEDA APAGADO (`mon_config.adelanto_app = 'apagado'`): se enciende hacia el 18 ene 2027 desde Cuentas de repartidores.
--
-- El delivery sube la foto del comprobante con el monto y la forma; a quien concilia (Carmen) le llega el aviso grande de pago por adelantado y responde:
-- confirmado, el dinero no ha caído o transferencia en proceso (con observación). El delivery lo ve al momento. Si en 12 minutos no responde (o se pide fuera
-- de su horario, lunes a viernes de 7:00 a 16:00), le llega también al respaldo: quien edita el módulo nuevo `cobros-adelanto-delivery` (Gabriela Rivera),
-- que confirma pagos de los deliverys sin acreditar nada. Sábado y domingo se marca igual y se valida el lunes.
-- Solo columnas en mon_despachos (ya protegida por espacio) y en mon_config. La lectura de Monday no toca estas columnas.
set local lock_timeout = '5s';

alter table mon_despachos add column if not exists adelanto_estado text;
alter table mon_despachos add column if not exists adelanto_orden_id uuid;
alter table mon_despachos add column if not exists adelanto_monto numeric(12, 2);
alter table mon_despachos add column if not exists adelanto_forma text;
alter table mon_despachos add column if not exists adelanto_foto text;
alter table mon_despachos add column if not exists adelanto_pedido_en timestamptz;
alter table mon_despachos add column if not exists adelanto_pedido_por text;
alter table mon_despachos add column if not exists adelanto_de_fin_semana boolean;
alter table mon_despachos add column if not exists adelanto_observacion text;
alter table mon_despachos add column if not exists adelanto_resuelto_por_nombre text;
alter table mon_despachos add column if not exists adelanto_resuelto_en timestamptz;
alter table mon_despachos add column if not exists adelanto_respaldo_en timestamptz;
alter table mon_despachos add column if not exists adelanto_foto_banco text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'mon_despachos_adelanto_estado_check') then
    alter table mon_despachos add constraint mon_despachos_adelanto_estado_check check (adelanto_estado is null or adelanto_estado in ('por_confirmar', 'en_proceso', 'confirmado', 'no_cayo', 'fin_semana'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'mon_despachos_adelanto_forma_check') then
    alter table mon_despachos add constraint mon_despachos_adelanto_forma_check check (adelanto_forma is null or adelanto_forma in ('yappy', 'transferencia'));
  end if;
end $$;

-- Lo que leen Cobros de tiendas y la carga programada: solo los que esperan.
create index if not exists mon_despachos_adelanto_espera_idx on mon_despachos (adelanto_pedido_en) where adelanto_estado in ('por_confirmar', 'en_proceso', 'fin_semana');

-- El interruptor: apagado, solo la cuenta de prueba o todos.
alter table mon_config add column if not exists adelanto_app text not null default 'apagado';
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'mon_config_adelanto_app_check') then
    alter table mon_config add constraint mon_config_adelanto_app_check check (adelanto_app in ('apagado', 'prueba', 'todos'));
  end if;
end $$;

-- El respaldo de Carmen: Gabriela Rivera (y el rol Admin, para que la revisión de «Estado del sistema» lo encuentre).
insert into permisos_persona (perfil_id, modulo, nivel)
select p.id, 'cobros-adelanto-delivery', 'edicion' from perfiles p
where p.nombre = 'Gabriela Rivera'
  and not exists (select 1 from permisos_persona q where q.perfil_id = p.id and q.modulo = 'cobros-adelanto-delivery');
insert into permisos_rol (rol_id, modulo, solo_lectura)
select r.id, 'cobros-adelanto-delivery', false from roles r
where r.nombre = 'Admin' and not exists (select 1 from permisos_rol q where q.rol_id = r.id and q.modulo = 'cobros-adelanto-delivery');

notify pgrst, 'reload schema';

select 'quedó: pago por adelantado desde la app (apagado)' as resultado,
  (select count(*) from information_schema.columns where table_name = 'mon_despachos' and column_name like 'adelanto\_%') as columnas_nuevas_13,
  (select count(*) from pg_constraint where conname in ('mon_despachos_adelanto_estado_check', 'mon_despachos_adelanto_forma_check', 'mon_config_adelanto_app_check')) as reglas_3,
  (select count(*) from pg_indexes where indexname = 'mon_despachos_adelanto_espera_idx') as indice_1,
  (select string_agg(distinct adelanto_app, ',') from mon_config) as interruptor_apagado,
  (select count(*) from permisos_persona q join perfiles p on p.id = q.perfil_id where q.modulo = 'cobros-adelanto-delivery' and p.nombre = 'Gabriela Rivera') as gabriela_1;
