-- Presencia en iComfly por persona (2 ene 2027, pedido de Jhokser): el conector de iComfly trae `empleados_conectados()` (quiénes están conectados ahora: último latido de menos de 5 minutos,
-- con su correo). Cada 5 minutos el servidor pregunta en cada tienda y anota aquí quién estaba conectado, enlazando a cada persona por su correo con su usuario del sistema. Sirve para
-- mostrar «Conectado en iComfly» en Rendimiento y en la Jornada, aparte del tiempo activo que mide la extensión (conectado no es lo mismo que trabajando). Una fila por persona, tienda
-- y minuto de consulta; cada fila vale ~5 minutos. Sin llave a auth.users a propósito: borrar una cuenta no debe bloquearse por esta tabla. Solo el servidor la lee y la escribe (RLS sin
-- políticas). Reversa: `supabase/rollbacks/1283_rollback.sql`.

create table if not exists icomfly_presencia (
  id uuid primary key default gen_random_uuid(),
  usuario_id uuid not null,
  tienda_id uuid not null references tiendas (id) on delete cascade,
  minuto timestamptz not null,
  creado_en timestamptz not null default now()
);
alter table icomfly_presencia enable row level security;
select espacio_proteger('icomfly_presencia');
alter table icomfly_presencia drop constraint if exists icomfly_presencia_espacio_minuto_key;
alter table icomfly_presencia add constraint icomfly_presencia_espacio_minuto_key unique (workspace_id, usuario_id, tienda_id, minuto);
create index if not exists icomfly_presencia_usuario_minuto on icomfly_presencia (usuario_id, minuto desc);
create index if not exists icomfly_presencia_minuto on icomfly_presencia (minuto);

notify pgrst, 'reload schema';

select case
  when to_regclass('icomfly_presencia') is not null
  then 'quedó: presencia en iComfly por persona'
  else 'NO quedó: revisa el error de arriba'
end as resultado;
