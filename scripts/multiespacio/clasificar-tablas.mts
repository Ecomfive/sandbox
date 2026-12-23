// Etapa 0 del plan multiinquilino: arma una base PGlite SIN datos con todas las migraciones y clasifica cada tabla de `public`
// (propia de un espacio / catálogo global por revisar / personas y roles). Solo lee el catálogo: no toca producción.
// Uso: npx tsx scripts/multiespacio/clasificar-tablas.mts [carpeta-salida]
/* eslint-disable @typescript-eslint/no-explicit-any */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { crearBaseConReintentos } from "./base-local.mjs";

const salida = process.argv[2] ?? join(process.cwd(), "seguridad/multiespacio");
mkdirSync(salida, { recursive: true });

const { db, fallas } = await crearBaseConReintentos(join(process.cwd(), "supabase/migrations"));

const q = async (sql: string): Promise<any[]> => (await db.query(sql)).rows;

const tablas = await q(`
  select c.oid, c.relname as tabla, c.relrowsecurity as rls,
    (select count(*)::int from pg_policy p where p.polrelid = c.oid) as politicas,
    (select string_agg(a.attname, ',' order by a.attnum) from pg_attribute a where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped) as columnas
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('r','p') order by c.relname`);

const fks = await q(`
  select conrelid::regclass::text as desde, confrelid::regclass::text as hacia
  from pg_constraint where contype = 'f' and connamespace = 'public'::regnamespace`);

const unicas = await q(`
  select conrelid::regclass::text as tabla, conname, pg_get_constraintdef(oid) as def
  from pg_constraint where contype = 'u' and connamespace = 'public'::regnamespace`);
const indicesUnicos = await q(`
  select tablename as tabla, indexname, indexdef from pg_indexes
  where schemaname = 'public' and indexdef ilike 'create unique index%' and indexname not in (select conname from pg_constraint where contype in ('p','u'))`);
const pk = await q(`select conrelid::regclass::text as tabla from pg_constraint where contype = 'p' and connamespace = 'public'::regnamespace`);

const funciones = await q(`
  select p.proname as nombre, p.prosecdef as definer, coalesce(array_to_string(p.proconfig, ';'), '') as config, pg_get_function_identity_arguments(p.oid) as args
  from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f' order by 1`);

const vistas = await q(`
  select c.relname as vista, c.relkind as tipo, coalesce(array_to_string(c.reloptions, ';'), '') as opciones
  from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('v','m') order by 1`);

const disparadores = await q(`
  select c.relname as tabla, t.tgname as disparador from pg_trigger t join pg_class c on c.oid = t.tgrelid
  where not t.tgisinternal and c.relnamespace = 'public'::regnamespace order by 1, 2`);

const buckets = await q(`select id, public, file_size_limit from storage.buckets order by id`);

const salientes = new Map<string, Set<string>>();
const entrantes = new Map<string, Set<string>>();
for (const f of fks) {
  const d = f.desde.replace(/^public\./, "");
  const h = f.hacia.replace(/^public\./, "");
  if (d === h) continue;
  (salientes.get(d) ?? salientes.set(d, new Set()).get(d)!).add(h);
  (entrantes.get(h) ?? entrantes.set(h, new Set()).get(h)!).add(d);
}
const nUnicas = new Map<string, number>();
for (const u of [...unicas, ...indicesUnicos]) {
  const t = u.tabla.replace(/^public\./, "");
  nUnicas.set(t, (nUnicas.get(t) ?? 0) + 1);
}
const conPk = new Set(pk.map((p) => p.tabla.replace(/^public\./, "")));

const RAICES_PERSONAS = /^(perfiles|roles|permisos_.*|perfil_.*)$/;
const TIENDA = /(^|,)(unidad_id|tienda_id|fin_unidad_id)(,|$)/;
const PERSONA = /(^|,)(perfil_id|usuario_id|creado_por|user_id)(,|$)/;

type Fila = { tabla: string; clase: string; motivo: string; columnas: number; rls: boolean; politicas: number; fk_salientes: string; referenciada_por: number; unicas: number; sin_pk: boolean; por_tienda: boolean; con_persona: boolean };
const filas: Fila[] = [];
for (const t of tablas) {
  const nombre = t.tabla as string;
  const cols = (t.columnas as string) ?? "";
  const sal = salientes.get(nombre) ?? new Set<string>();
  const ent = entrantes.get(nombre) ?? new Set<string>();
  const porTienda = TIENDA.test(cols) || sal.has("fin_unidades");
  const conPersona = PERSONA.test(cols);
  let clase = "propia";
  let motivo = "dato de negocio: lleva workspace_id";
  if (RAICES_PERSONAS.test(nombre)) {
    clase = "personas_roles";
    motivo = "identidad/roles/permisos: se separa identidad global de pertenencia y rol por espacio";
  } else if (nombre === "fin_unidades") {
    clase = "propia";
    motivo = "la tienda es la unidad que pertenece a un espacio (como en la app de Jorge)";
  } else if (sal.size === 0 && ent.size >= 3 && !conPersona && cols.split(",").length <= 10) {
    clase = "catalogo_global_revisar";
    motivo = `sin FK salientes, referenciada por ${ent.size} tablas, pocas columnas: ¿catálogo común?`;
  } else if (porTienda) {
    motivo = "dato de negocio ligado a una tienda: lleva workspace_id (y se mueve con la tienda)";
  }
  filas.push({
    tabla: nombre, clase, motivo, columnas: cols ? cols.split(",").length : 0, rls: !!t.rls, politicas: t.politicas,
    fk_salientes: [...sal].sort().join(" "), referenciada_por: ent.size, unicas: nUnicas.get(nombre) ?? 0, sin_pk: !conPk.has(nombre), por_tienda: porTienda, con_persona: conPersona,
  });
}

const csv = (rows: Record<string, unknown>[]) => {
  if (rows.length === 0) return "";
  const cab = Object.keys(rows[0]);
  const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  return "﻿" + [cab.join(","), ...rows.map((r) => cab.map((c) => esc(r[c])).join(","))].join("\n") + "\n";
};
writeFileSync(join(salida, "clasificacion-tablas.csv"), csv(filas));
writeFileSync(join(salida, "funciones.csv"), csv(funciones));
writeFileSync(join(salida, "vistas.csv"), csv(vistas));
writeFileSync(join(salida, "disparadores.csv"), csv(disparadores));
writeFileSync(join(salida, "claves-unicas.csv"), csv([...unicas.map((u) => ({ tabla: u.tabla, nombre: u.conname, definicion: u.def })), ...indicesUnicos.map((u) => ({ tabla: u.tabla, nombre: u.indexname, definicion: u.indexdef }))]));

const cuenta = (f: (x: Fila) => boolean) => filas.filter(f).length;
const resumen = {
  migraciones_con_error: fallas.length,
  tablas: filas.length,
  propia: cuenta((x) => x.clase === "propia"),
  personas_roles: cuenta((x) => x.clase === "personas_roles"),
  catalogo_global_revisar: cuenta((x) => x.clase === "catalogo_global_revisar"),
  ligadas_a_tienda: cuenta((x) => x.por_tienda),
  con_columna_de_persona: cuenta((x) => x.con_persona),
  sin_rls: cuenta((x) => !x.rls),
  con_politicas_rls: cuenta((x) => x.politicas > 0),
  sin_clave_primaria: cuenta((x) => x.sin_pk),
  funciones: funciones.length,
  funciones_security_definer: funciones.filter((f) => f.definer).length,
  funciones_definer_sin_search_path: funciones.filter((f) => f.definer && !/search_path/.test(f.config)).length,
  vistas: vistas.length,
  vistas_sin_security_invoker: vistas.filter((v) => !/security_invoker=(true|on)/.test(v.opciones)).length,
  disparadores: disparadores.length,
  claves_unicas: unicas.length + indicesUnicos.length,
  buckets: buckets.map((b) => b.id),
};
writeFileSync(join(salida, "resumen.json"), JSON.stringify({ resumen, fallas }, null, 2));
console.log(JSON.stringify(resumen, null, 2));
if (fallas.length) console.log("Migraciones con error (primeras 10):\n" + fallas.slice(0, 10).join("\n"));
await db.close();
