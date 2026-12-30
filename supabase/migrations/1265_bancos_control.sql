-- Conciliación bancaria › Control (30 dic 2026, pedido de María José): quién entra y descarga lo de los bancos, aviso cuando falta un archivo o falla una lectura, y los
-- archivos que el banco manda por correo, en solo lectura. El correo queda sin conectar hasta que alguien lo autorice. Se puede correr dos veces.
-- Reversa: supabase/rollbacks/1265_rollback.sql

-- 1. El buzón: uno por espacio. Los permisos de Google van cifrados (AES-GCM, `FACTURAS_TOKEN_KEY`), como en Facturas del equipo.
create table if not exists conc_buzon (
  id uuid primary key default gen_random_uuid(),
  correo text not null,
  access_token_cifrado text not null,
  refresh_token_cifrado text not null,
  access_expira timestamptz not null,
  -- De quién se aceptan archivos: un correo o un dominio. Vacío = no se lee nada.
  remitentes text[] not null default '{}',
  leer_desde date not null,
  ultima_lectura timestamptz,
  ultimo_error text,
  conectado_por uuid references perfiles(id) on delete set null,
  conectado_por_nombre text,
  conectado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now()
);

-- 2. Lo que llegó: un archivo por fila. Una persona lo carga; nada entra solo a la conciliación.
create table if not exists conc_correo_archivos (
  id uuid primary key default gen_random_uuid(),
  mensaje_id text not null,
  de text not null,
  asunto text,
  recibido_en timestamptz,
  nombre text not null,
  bytes integer not null default 0,
  huella text not null,
  ruta text,
  estado text not null default 'nuevo' check (estado in ('nuevo', 'cargado', 'descartado', 'sin_archivo')),
  resuelto_por uuid references perfiles(id) on delete set null,
  resuelto_por_nombre text,
  resuelto_en timestamptz,
  creado_en timestamptz not null default now()
);

alter table conc_buzon enable row level security;
alter table conc_correo_archivos enable row level security;
select espacio_proteger('conc_buzon');
select espacio_proteger('conc_correo_archivos');
create unique index if not exists conc_buzon_uno on conc_buzon (workspace_id);
create unique index if not exists conc_correo_archivos_huella on conc_correo_archivos (workspace_id, huella);
create index if not exists conc_correo_archivos_estado on conc_correo_archivos (estado, recibido_en desc);

insert into storage.buckets (id, name, public, file_size_limit)
values ('conc-correo', 'conc-correo', false, 10485760)
on conflict (id) do nothing;

-- 3. El aviso «banco» (mismo método de la 1262: conserva los tipos que ya tiene el check).
do $$
declare
  r record;
  m text[];
  v text;
  valores text[] := array['mencion', 'proveedor', 'tarea', 'sin_stock', 'whatsapp', 'remision', 'cierre', 'llegada', 'adelanto', 'seguridad', 'novedad', 'sku_shopify', 'ia_icomfly', 'banco'];
begin
  for r in
    select c.conname, pg_get_constraintdef(c.oid) as def from pg_constraint c
    where c.conrelid = 'public.notificaciones_usuario'::regclass and c.contype = 'c' and pg_get_constraintdef(c.oid) ilike '%tipo%'
  loop
    for m in select regexp_matches(r.def, '''([^'']+)''', 'g') loop
      foreach v in array (case when left(m[1], 1) = '{' then string_to_array(btrim(m[1], '{}'), ',') else array[m[1]] end) loop
        v := btrim(v, ' "');
        if v <> '' and not (v = any (valores)) then
          valores := valores || v;
        end if;
      end loop;
    end loop;
    execute format('alter table public.notificaciones_usuario drop constraint %I', r.conname);
  end loop;
  execute format('alter table public.notificaciones_usuario add constraint notificaciones_usuario_tipo_check check (tipo = any (%L::text[])) not valid', valores);
end $$;

-- 4. El permiso para ver Control: los roles que administran Usuarios y roles, y María José. Quien solo concilia no lo recibe.
insert into permisos_rol (rol_id, modulo, solo_lectura)
select b.rol_id, 'bancos-control', false from permisos_rol b
where b.modulo = 'usuarios' and not b.solo_lectura and not exists (select 1 from permisos_rol p where p.rol_id = b.rol_id and p.modulo = 'bancos-control');
insert into permisos_persona (perfil_id, modulo, nivel)
select p.id, 'bancos-control', 'edicion' from perfiles p
where p.activo and lower(btrim(p.nombre)) in ('maría josé aponte', 'maria jose aponte', 'maría jose aponte', 'maria josé aponte')
  and not exists (select 1 from permisos_persona x where x.perfil_id = p.id and x.modulo = 'bancos-control');

-- 5. El aviso arranca con María José; se cambia en la pantalla.
insert into fin_config (clave, valor)
select 'conc_avisos_bancos', jsonb_build_object('personas', jsonb_agg(p.id)) from perfiles p
where p.activo and lower(btrim(p.nombre)) in ('maría josé aponte', 'maria jose aponte', 'maría jose aponte', 'maria josé aponte')
having count(*) > 0 and not exists (select 1 from fin_config where clave = 'conc_avisos_bancos');

notify pgrst, 'reload schema';

-- Revisión: las cuatro primeras deben decir «sí»; después, quién quedó con Control.
select 'buzón' as que, case when to_regclass('public.conc_buzon') is not null then 'sí' else 'NO' end as quedo
union all select 'archivos del correo', case when to_regclass('public.conc_correo_archivos') is not null then 'sí' else 'NO' end
union all select 'almacén privado', case when exists (select 1 from storage.buckets where id = 'conc-correo' and not public) then 'sí' else 'NO' end
union all select 'aviso «banco»', case when (select pg_get_constraintdef(oid) ilike '%banco%' from pg_constraint where conname = 'notificaciones_usuario_tipo_check') then 'sí' else 'NO' end
union all select 've Control: ' || coalesce(p.nombre, p.email), pp.nivel from permisos_persona pp join perfiles p on p.id = pp.perfil_id where pp.modulo = 'bancos-control'
union all select 've Control: rol ' || r.nombre, case when pr.solo_lectura then 'lectura' else 'edicion' end from permisos_rol pr join roles r on r.id = pr.rol_id where pr.modulo = 'bancos-control';
