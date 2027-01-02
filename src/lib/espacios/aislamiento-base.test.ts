// La prueba de Hernán, en la base: dos espacios, y desde uno se intenta ver, cambiar y borrar lo del otro. Corre sobre TODAS las tablas (no una muestra) y como entra
// PostgREST de verdad: sesión `authenticator` → `service_role` → `espacio_pre_peticion()`. Si PGlite no está instalado, se salta.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { test, before, after } from "node:test";
import { nombraAlPrincipal } from "./nombres-principal";
import assert from "node:assert/strict";
import { join } from "node:path";
import { ESPACIO_1_ID } from "./constantes";

const E2 = "00000000-0000-4000-8000-0000000000e2";
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const SOLO_1 = uuid(101), SOLO_2 = uuid(102), EN_LOS_DOS = uuid(103);
let db: any = null;
let salto: string | undefined;
let rol1 = "", rol2 = "";
const sembradas: string[] = [];
const noSembradas: string[] = [];

const q = async (sql: string, p: unknown[] = []): Promise<any[]> => (await db.query(sql, p)).rows;
class Deshacer extends Error {}

/** Una petición como las de PostgREST. `guardar` = se confirma; si no, se deshace al terminar. */
async function peticion<T>(espacio: string | null | { todos: true }, tarea: (c: (sql: string, p?: unknown[]) => Promise<{ rows: any[]; affectedRows: number }>) => Promise<T>, op: { rol?: string; guardar?: boolean } = {}): Promise<T> {
  await db.exec("set session authorization authenticator");
  let salida!: T;
  try {
    await db.transaction(async (tx: any) => {
      await tx.exec(`set local role ${op.rol ?? "service_role"}`);
      await tx.query("select set_config('request.headers', $1, true)", [JSON.stringify(!espacio ? {} : typeof espacio === "string" ? { "x-espacio": espacio } : { "x-espacios-todos": "1" })]);
      await tx.query("select espacio_pre_peticion()");
      salida = await tarea(async (sql, p = []) => tx.query(sql, p));
      if (!op.guardar) throw new Deshacer();
    });
  } catch (e) {
    if (!(e instanceof Deshacer)) throw e;
  } finally {
    await db.exec("set session authorization postgres");
  }
  return salida;
}

/** Copia la forma de una fila válida para una tabla cualquiera: solo las columnas obligatorias, con un valor de su tipo. Sin llaves foráneas ni disparadores (réplica). */
function valorPara(c: any, n: number): string {
  if (c.enumvals) return `'${c.enumvals[0]}'`;
  const t = c.tipo as string;
  if (t.endsWith("[]")) return `'{}'`;
  if (t === "uuid") return `'${uuid(5000 + n)}'`;
  if (/^(integer|bigint|smallint|numeric|real|double)/.test(t)) return "1";
  if (t === "boolean") return "true";
  if (t === "date") return `'2026-12-01'`;
  if (/^timestamp/.test(t)) return `'2026-12-01T00:00:00Z'`;
  if (/^time/.test(t)) return `'10:00'`;
  if (/^jsonb?$/.test(t)) return `'{}'`;
  return `'x${n}'`;
}

before(async () => {
  try {
    const { crearBaseConReintentos } = await import("../../../scripts/multiespacio/base-local.mjs");
    ({ db } = await crearBaseConReintentos(join(process.cwd(), "supabase/migrations")));
  } catch (e) {
    // Solo se omite si la computadora no tiene PGlite: cualquier otra falla es una falla.
    if (!/PGlite/.test((e as Error).message)) throw e;
    salto = `PGlite no disponible: ${(e as Error).message.slice(0, 80)}`;
    return;
  }
  await db.query(`insert into workspaces(id, nombre) values ($1, 'Espacio 2')`, [E2]);
  for (const [id, correo] of [[SOLO_1, "uno@x.test"], [SOLO_2, "dos@x.test"], [EN_LOS_DOS, "ambos@x.test"]]) await db.query(`insert into auth.users(id, email) values ($1, $2)`, [id, correo]);
  rol1 = (await q(`insert into roles(nombre, workspace_id) values ('Rol E1', $1) returning id`, [ESPACIO_1_ID]))[0].id;
  rol2 = (await q(`insert into roles(nombre, workspace_id) values ('Rol E2', $1) returning id`, [E2]))[0].id;
  await db.query(`insert into permisos_rol(rol_id, modulo) values ($1, 'finanzas'), ($2, 'bodegas')`, [rol1, rol2]);
  await peticion(ESPACIO_1_ID, async (c) => {
    await c(`insert into perfiles(id, email, nombre, rol_id) values ($1, 'uno@x.test', 'Uno', $2)`, [SOLO_1, rol1]);
    await c(`insert into perfiles(id, email, nombre, rol_id) values ($1, 'ambos@x.test', 'Ambos', $2)`, [EN_LOS_DOS, rol1]);
  }, { guardar: true });
  await peticion(E2, (c) => c(`insert into perfiles(id, email, nombre, rol_id) values ($1, 'dos@x.test', 'Dos', $2)`, [SOLO_2, rol2]), { guardar: true });
  await db.query(`insert into workspace_miembros(workspace_id, perfil_id, rol_id) values ($1, $2, $3)`, [E2, EN_LOS_DOS, rol2]);

  // Una fila del Espacio 1 y otra del 2 en CADA tabla con datos propios.
  const cols = await q(`
    select c.relname as tabla, a.attname as col, format_type(a.atttypid, null) as tipo,
      (select array_agg(e.enumlabel order by e.enumsortorder) from pg_enum e where e.enumtypid = a.atttypid) as enumvals,
      exists (select 1 from pg_index i where i.indrelid = c.oid and i.indisunique and a.attnum = any (i.indkey)) as en_unica
    from pg_class c join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
    where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and a.attnotnull and not a.atthasdef and a.attidentity = '' and a.attname <> 'workspace_id'
      and exists (select 1 from pg_attribute w where w.attrelid = c.oid and w.attname = 'workspace_id') order by 1, a.attnum`);
  const checks = await q(`select conrelid::regclass::text as tabla, conname from pg_constraint where contype = 'c' and connamespace = 'public'::regnamespace`);
  const tablas = (await q(`select c.relname t from pg_class c join pg_attribute a on a.attrelid = c.oid and a.attname = 'workspace_id' where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relname not in ('workspace_miembros','roles') order by 1`)).map((r) => r.t as string);
  await db.exec("begin");
  for (const k of checks) if (tablas.includes(k.tabla.replace(/"/g, ""))) await db.exec(`alter table ${k.tabla} drop constraint "${k.conname}"`);
  await db.exec("commit; set session_replication_role = replica");
  let n = 0;
  for (const t of tablas) {
    const mias = cols.filter((c) => c.tabla === t);
    try {
      for (const ws of [ESPACIO_1_ID, E2]) {
        n++;
        // Las migraciones ya dejaron una fila de configuración en el Espacio 1 (p. ej. las reglas de la jornada): esa sirve.
        if ((await db.query(`select 1 from "${t}" where workspace_id = '${ws}' limit 1`)).rows.length) continue;
        await db.query(`insert into "${t}" (${["workspace_id", ...mias.map((c) => `"${c.col}"`)].join(",")}) values (${[`'${ws}'`, ...mias.map((c) => valorPara(c, n))].join(",")})`);
      }
      sembradas.push(t);
    } catch (e) {
      noSembradas.push(`${t}: ${(e as Error).message.split("\n")[0]}`);
    }
  }
  await db.exec("set session_replication_role = origin");
}, { timeout: 120_000 });
after(async () => { await db?.close(); });

const prueba = (nombre: string, f: () => Promise<void>) => test(nombre, async (t) => (salto ? t.skip(salto) : f()));

prueba("la siembra cubre todas las tablas con datos propios", async () => {
  assert.deepEqual(noSembradas, []);
  assert.ok(sembradas.length > 400, `solo ${sembradas.length}`);
});

prueba("VER: desde el Espacio 2 no aparece ni una fila del Espacio 1, y al revés, en ninguna tabla", async () => {
  for (const [yo, otro] of [[E2, ESPACIO_1_ID], [ESPACIO_1_ID, E2]]) {
    const fugas = await peticion(yo, async (c) => {
      const mal: string[] = [];
      for (const t of sembradas) {
        const r = (await c(`select count(*) filter (where workspace_id = $1)::int as ajenas, count(*) filter (where workspace_id = $2)::int as mias from "${t}"`, [otro, yo])).rows[0];
        if (r.ajenas !== 0 || r.mias < 1) mal.push(`${t}: ajenas=${r.ajenas} mías=${r.mias}`);
      }
      return mal;
    });
    assert.deepEqual(fugas, []);
  }
});

prueba("CAMBIAR y BORRAR: apuntando directo a las filas del otro espacio, no se toca ninguna", async () => {
  const mal = await peticion(E2, async (c) => {
    const m: string[] = [];
    for (const t of sembradas) {
      const u = await c(`update "${t}" set workspace_id = workspace_id where workspace_id = $1`, [ESPACIO_1_ID]);
      const d = await c(`delete from "${t}" where workspace_id = $1`, [ESPACIO_1_ID]);
      if (u.affectedRows || d.affectedRows) m.push(t);
    }
    return m;
  });
  assert.deepEqual(mal, []);
});

prueba("METER o MUDAR filas al otro espacio: la base lo rechaza en todas las tablas", async () => {
  const politicas = await q(`select tablename t from pg_policies where schemaname='public' and policyname='espacio' and with_check like '%workspace_id%espacio_actual%' and qual like '%workspace_id%espacio_actual%' and cmd='ALL'`);
  const con = new Set(politicas.map((r) => r.t));
  assert.deepEqual(sembradas.filter((t) => !con.has(t)), []);
  await assert.rejects(peticion(E2, (c) => c(`insert into fin_config(clave, valor, workspace_id) values ('ROBADA', '{}', $1)`, [ESPACIO_1_ID])), /row-level security/);
  await assert.rejects(peticion(E2, (c) => c(`update fin_config set workspace_id = $1`, [ESPACIO_1_ID])), /row-level security/);
});

prueba("una fila nueva que no dice su espacio cae en el de la petición (y sin cabecera, en el Espacio 1)", async () => {
  const ws = (e: string | null) => peticion(e, async (c) => (await c(`insert into fin_config(clave, valor) values ('NUEVA', '{}') returning workspace_id w`)).rows[0].w);
  assert.equal(await ws(E2), E2);
  assert.equal(await ws(ESPACIO_1_ID), ESPACIO_1_ID);
  assert.equal(await ws(null), ESPACIO_1_ID);
});

prueba("VISTAS: ninguna muestra filas del otro espacio ni se salta las reglas", async () => {
  const vistas = (await q(`select relname v, coalesce(reloptions::text[] && array['security_invoker=true','security_invoker=on'], false) ok from pg_class where relnamespace='public'::regnamespace and relkind='v'`));
  assert.ok(vistas.length >= 34);
  assert.deepEqual(vistas.filter((v) => !v.ok).map((v) => v.v), []);
  const fallan = await peticion(E2, async (c) => {
    const m: string[] = [];
    for (const { v } of vistas) {
      await c("savepoint s");
      try { await c(`select * from "${v}" limit 5`); } catch (e) { m.push(`${v}: ${(e as Error).message}`); await c("rollback to savepoint s"); }
    }
    return m;
  });
  assert.deepEqual(fallan, []);
});

prueba("FUNCIONES: solo quedan elevadas las que no tocan datos de un espacio", async () => {
  const elevadas = (await q(`select proname n from pg_proc where pronamespace='public'::regnamespace and prosecdef order by 1`)).map((r) => r.n);
  assert.deepEqual(elevadas, ["cerrar_sesiones_usuario", "espacio_persona_compartida", "limite_peticiones", "limite_reiniciar", "limite_sumar", "marcar_primer_ingreso"]);
  // La que cierra sesiones de cualquier cuenta no se puede llamar con el rol de un espacio: el servidor la pide aparte, tras revisar de quién es la cuenta.
  await assert.rejects(peticion(E2, (c) => c(`select cerrar_sesiones_usuario($1)`, [SOLO_1])), /permission denied/);
  await assert.rejects(peticion(E2, (c) => c(`select espacio_proteger('fin_config')`)), /permission denied/);
});

prueba("una función con ON CONFLICT guarda en el espacio de la petición y no pisa la fila del otro", async () => {
  // El disparador de compras anota tiendas y etiquetas nuevas con «on conflict (nombre)».
  const r = await peticion(E2, async (c) => {
    await c(`insert into wms_compras_etiquetas(nombre) values ('IGUAL')`);
    return (await c(`select count(*)::int n from wms_compras_etiquetas where nombre = 'IGUAL'`)).rows[0].n;
  });
  assert.equal(r, 1);
  const sinCambiar = await q(`select proname n from pg_proc where pronamespace='public'::regnamespace and prosrc ~* 'on conflict\\s*\\(\\s*origen_clave'`);
  assert.deepEqual(sinCambiar, []);
});

prueba("PERSONAS: cada espacio ve solo a su gente, con el rol que tiene AHÍ", async () => {
  const ver = (e: string, de: string) => peticion(e, async (c) => (await c(`select id, rol_id from ${de} where id = any($1) order by email`, [[SOLO_1, SOLO_2, EN_LOS_DOS]])).rows);
  assert.deepEqual((await ver(E2, "perfiles")).map((p) => p.id), [EN_LOS_DOS, SOLO_2]);
  assert.deepEqual(await ver(E2, "perfiles_del_espacio"), [{ id: EN_LOS_DOS, rol_id: rol2 }, { id: SOLO_2, rol_id: rol2 }]);
  assert.deepEqual((await ver(ESPACIO_1_ID, "perfiles")).map((p) => p.id), [EN_LOS_DOS, SOLO_1]);
  // Quien se creó desde el Espacio 2 no entró al Espacio 1.
  assert.deepEqual((await q(`select workspace_id w from workspace_miembros where perfil_id = $1`, [SOLO_2])).map((r) => r.w), [E2]);
});

prueba("CATÁLOGOS COMUNES: el Espacio 2 ve las plataformas y los tipos de gasto, pero no las tiendas ni las cuentas entre empresas del Espacio 1, y no los cambia", async () => {
  const nombres = (e: string, t: string) => peticion(e, async (c) => (await c(`select nombre from ${t} order by nombre`)).rows.map((r: { nombre: string }) => r.nombre));
  const [p1, p2, t1, t2] = [await nombres(ESPACIO_1_ID, "plataformas"), await nombres(E2, "plataformas"), await nombres(ESPACIO_1_ID, "fin_tipos"), await nombres(E2, "fin_tipos")];
  assert.ok(p1.includes("Kenku") && t1.some((n: string) => n.startsWith("INTERCOMPANY")));
  assert.ok(p2.includes("Dropi") && !p2.some(nombraAlPrincipal), p2.join(", "));
  assert.ok(t2.includes("Ingresos") && !t2.some((n: string) => n.startsWith("INTERCOMPANY") || nombraAlPrincipal(n)));
  assert.equal(await peticion(E2, async (c) => (await c(`update plataformas set nombre = 'x'`)).affectedRows ?? 0), 0);
});

prueba("ROLES Y PERMISOS: no se ven ni se cambian los del otro espacio", async () => {
  assert.deepEqual(await peticion(E2, async (c) => (await c(`select modulo from permisos_rol`)).rows.map((r) => r.modulo)), ["bodegas"]);
  await assert.rejects(peticion(E2, (c) => c(`insert into permisos_rol(rol_id, modulo) values ($1, 'usuarios')`, [rol1])), /row-level security/);
  assert.equal(await peticion(E2, async (c) => (await c(`delete from permisos_rol where rol_id = $1`, [rol1])).affectedRows), 0);
});

prueba("usar la app (anotar su actividad, su foto) no le cambia el rol a nadie en su espacio; suspenderla no se lo borra; y volver a un rol anterior sí se guarda", async () => {
  const otro = (await q(`insert into roles(nombre, workspace_id) values ('Otro rol E2', $1) returning id`, [E2]))[0].id;
  const enDos = async (id: string) => (await q(`select rol_id, activo from workspace_miembros where workspace_id = $1 and perfil_id = $2`, [E2, id]))[0];
  for (const id of [SOLO_2, EN_LOS_DOS]) {
    // Quien administra la plataforma le puso el rol en la página Espacios: su perfil sigue diciendo otra cosa (o nada).
    await db.query(`update workspace_miembros set rol_id = $1 where workspace_id = $2 and perfil_id = $3`, [otro, E2, id]);
    const perfil = (await q(`select rol_id, activo from perfiles where id = $1`, [id]))[0];
    await peticion(E2, (c) => c(`update perfiles set ultima_actividad_en = now(), avatar_url = 'x' where id = $1`, [id]), { guardar: true });
    assert.deepEqual(await enDos(id), { rol_id: otro, activo: true });
    await peticion(E2, (c) => c(`update perfiles set activo = false where id = $1`, [id]), { guardar: true });
    assert.deepEqual(await enDos(id), { rol_id: otro, activo: false });
    await peticion(E2, (c) => c(`update perfiles set activo = true, rol_id = $2 where id = $1`, [id, rol2]), { guardar: true });
    assert.deepEqual(await enDos(id), { rol_id: rol2, activo: true });
    if (id === EN_LOS_DOS) assert.deepEqual(await q(`select rol_id, activo from perfiles where id = $1`, [id]), [perfil]);
  }
  await db.query(`delete from roles where id = $1`, [otro]);
});

prueba("suspender o cambiar el rol desde el Espacio 2 no toca su acceso al Espacio 1", async () => {
  await peticion(E2, (c) => c(`update perfiles set rol_id = null, activo = false where id = $1`, [EN_LOS_DOS]), { guardar: true });
  const m = await q(`select workspace_id w, rol_id, activo from workspace_miembros where perfil_id = $1 order by workspace_id = $2 desc`, [EN_LOS_DOS, ESPACIO_1_ID]);
  assert.deepEqual(m, [{ w: ESPACIO_1_ID, rol_id: rol1, activo: true }, { w: E2, rol_id: null, activo: false }]);
  assert.deepEqual(await q(`select rol_id, activo from perfiles where id = $1`, [EN_LOS_DOS]), [{ rol_id: rol1, activo: true }]);
});

prueba("no se puede cambiar el correo de alguien de otro espacio, ni hacerse administrador de la plataforma, ni meter gente ajena", async () => {
  await assert.rejects(peticion(E2, (c) => c(`update perfiles set email = 'robo@x.test' where id = $1`, [EN_LOS_DOS])), /también está en otro espacio/);
  assert.equal(await peticion(E2, async (c) => (await c(`update perfiles set email = 'robo@x.test' where id = $1`, [SOLO_1])).affectedRows), 0);
  await assert.rejects(peticion(E2, (c) => c(`update perfiles set admin_plataforma = true where id = $1`, [SOLO_2])), /no se hace desde la app/);
  await assert.rejects(peticion(E2, (c) => c(`insert into workspace_miembros(workspace_id, perfil_id, rol_id) values ($1, $2, $3)`, [ESPACIO_1_ID, SOLO_2, rol1])), /row-level security/);
});

prueba("no se sabe que existe otro espacio, y no se puede cambiar el propio", async () => {
  assert.deepEqual(await peticion(E2, async (c) => (await c(`select id from workspaces`)).rows.map((r) => r.id)), [E2]);
  assert.equal(await peticion(E2, async (c) => (await c(`update workspaces set nombre = 'Otro nombre'`)).affectedRows), 0);
});

prueba("la cabecera solo vale con la llave de servicio, y una cabecera rara se rechaza", async () => {
  assert.equal(await peticion(E2, async (c) => (await c(`select current_user::text u`)).rows[0].u, { rol: "anon" }), "anon");
  await assert.rejects(peticion(E2, (c) => c(`select * from fin_config`), { rol: "anon" }), /permission denied/);
  await assert.rejects(peticion("no-es-un-espacio", (c) => c(`select 1`)), /Espacio no válido/);
});

prueba("EL CANDADO: sin decir el espacio (interruptor apagado, versión vieja, script) solo se ve y se toca el Espacio 1, y el de una petición no se le queda a la siguiente", async () => {
  await peticion(E2, (c) => c(`select 1`), { guardar: true });
  const r = await peticion(null, async (c) => (await c(`select current_user::text u, espacio_actual() e, (select count(distinct workspace_id)::int from fin_config) n`)).rows[0]);
  assert.deepEqual(r, { u: "app_espacio", e: ESPACIO_1_ID, n: 1 });
  const ajenas = await peticion(null, async (c) => {
    const mal: string[] = [];
    for (const t of sembradas) if ((await c(`select count(*)::int n from "${t}" where workspace_id <> $1`, [ESPACIO_1_ID])).rows[0].n) mal.push(t);
    return mal;
  });
  assert.deepEqual(ajenas, []);
  // Quien es solo de otro espacio no tiene ni perfil: el sistema no lo deja entrar. Quien es de Ecomfive entra como siempre.
  const gente = await peticion(null, async (c) => (await c(`select id from perfiles where id = any($1) order by email`, [[SOLO_1, SOLO_2, EN_LOS_DOS]])).rows.map((p) => p.id));
  assert.deepEqual(gente, [EN_LOS_DOS, SOLO_1]);
});

prueba("ver todos los espacios hay que pedirlo a propósito, y solo vale con la llave de servicio", async () => {
  const r = await peticion({ todos: true }, async (c) => (await c(`select current_user::text u, (select count(distinct workspace_id)::int from fin_config) n`)).rows[0]);
  assert.deepEqual(r, { u: "service_role", n: 2 });
  await assert.rejects(peticion({ todos: true }, (c) => c(`select * from fin_config`), { rol: "anon" }), /permission denied/);
});

prueba("el tope de intentos de ingreso, que corre antes de saber quién es, sigue sirviendo sin espacio", async () => {
  const contar = () => peticion(null, async (c) => (await c(`select * from limite_sumar('prueba-candado', 900, 1)`)).rows.length, { guardar: true });
  assert.equal(await contar(), 1);
});
