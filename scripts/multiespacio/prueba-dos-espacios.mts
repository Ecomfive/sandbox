// La prueba que pidió Hernán, con la app COMPILADA corriendo (22 dic 2026): se crea un espacio nuevo desde la app, se mira pantalla por pantalla que esté vacío, y una persona que
// solo es de ese espacio intenta ver, cambiar y borrar lo del Espacio 1 por todas las pantallas, rutas de API y acciones del servidor.
//
// El Espacio 1 se llena con UNA fila en cada tabla, toda con la misma marca: los textos dicen FUGA, los números son 987654 y TODOS los ids son el mismo (`X`). Así una fuga se
// ve en cualquier página, y un solo id sirve para atacar cualquier acción. Al final, la misma batería con una persona del Espacio 1 demuestra que la prueba sí detecta y sí muerde.
//
// Uso: compilar con NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54399 y las dos claves de Supabase = CLAVE (64 letras); luego
//   CLAVE=… npx tsx scripts/multiespacio/prueba-dos-espacios.mts [carpeta-del-informe] [parte]
// Partes, cada una con su base y su servidor, para correrlas a la vez: `ver` (pantallas), `colarse` (cookie cambiada, persona sin espacio), `conexiones` (las claves propias del espacio nuevo), `ataque-1`…`ataque-3` (acciones), `control-ve`, `control-cambia`, `pestanas` (dos pestañas en espacios distintos, con el Chrome del equipo) y `apagado` (la variable borrada con dos espacios en uso). Sin parte, todo seguido.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync, appendFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { crearBaseConReintentos } from "./base-local.mjs";
import { crearServidor } from "../preview/postgrest.mjs";
import { cookieSesion } from "../preview/sesion.mjs";
import { SERVICIOS_CONEXION, variableDe } from "../../src/lib/espacios/catalogo-conexiones";
import { MODULOS } from "../../src/lib/modulos";
import { ESPACIO_1_ID as E1 } from "../../src/lib/espacios/constantes";
import { vecesQueNombra } from "../../src/lib/espacios/nombres-principal";

const RAIZ = process.cwd();
const SALIDA = process.argv[2] ?? join(RAIZ, ".preview", "dos-espacios");
const CLAVE = process.env.CLAVE ?? "";
const PARTE = process.argv[3] ?? "todo";
const orden = ["todo", "ver", "ataque-1", "ataque-2", "ataque-3", "control-ve", "colarse", "control-cambia", "conexiones", "pestanas", "apagado"].indexOf(PARTE);
if (orden < 0) throw new Error(`No hay parte «${PARTE}»`);
const toca = (p: string) => PARTE === "todo" || PARTE.startsWith(p);
const trozo = PARTE.startsWith("ataque-") ? Number(PARTE.slice(7)) - 1 : null;
const PUERTO_COMPILADO = 54399, PUERTO_BASE = PUERTO_COMPILADO + orden, PUERTO = 3199 + orden;
const APP = `http://127.0.0.1:${PUERTO}`;
const JEFE = "00000000-0000-4000-8000-0000000000d3"; // administra la plataforma y crea el espacio (por eso es miembro de los dos; no lleva la marca)
const X = "00000000-0000-4000-8000-0000000fa9a1"; // la persona del Espacio 1 y, a la vez, el id de TODAS sus filas
const DOS = "00000000-0000-4000-8000-0000000000d2"; // solo del espacio nuevo
const NADIE = "00000000-0000-4000-8000-0000000000d0"; // con cuenta, sin espacio
const MARCA = /FUGA|987[.,\s\u00a0]?654/;
mkdirSync(SALIDA, { recursive: true });
for (const f of ["base.log", "next.log", "salidas.log"]) rmSync(join(SALIDA, f), { force: true });

let malas = 0;
const veredicto = (nombre: string, fallas: string[], extra = "") => {
  if (fallas.length) malas++;
  console.log(`${fallas.length ? "✖" : "✔"} ${nombre}${extra ? ` — ${extra}` : ""}${fallas.length ? `\n    ${fallas.slice(0, 25).join("\n    ")}${fallas.length > 25 ? `\n    …y ${fallas.length - 25} más` : ""}` : ""}`);
};
const t0 = Date.now();
const paso = (s: string) => console.log(`\n[${((Date.now() - t0) / 1000).toFixed(0)} s] ${s}`);

// ───────── La base: Espacio 1 lleno, una persona en cada lado
paso("base");
const { db } = (await crearBaseConReintentos(join(RAIZ, "supabase/migrations"))) as { db: any };
// Siempre como dueño de la base, aunque PGlite tenga puesto el rol de la última petición de la app.
const q = (sql: string, p: unknown[] = []): Promise<any[]> => db.transaction(async (tx: any) => { await tx.exec("set local session authorization postgres; set local role none"); return (await tx.query(sql, p)).rows; });
for (const [id, correo] of [[X, "fuga@x.test"], [DOS, "dos@x.test"], [NADIE, "nadie@x.test"], [JEFE, "jefe@x.test"]]) await q(`insert into auth.users(id, email) values ($1, $2)`, [id, correo]);
await q(`insert into roles(id, nombre, workspace_id) values ($1, 'FUGA rol', $2)`, [X, E1]);
for (const m of MODULOS) await q(`insert into permisos_rol(rol_id, modulo) values ($1, $2) on conflict do nothing`, [X, m.clave]);
await q(`insert into perfiles(id, email, nombre, rol_id, activo, admin_plataforma, primer_ingreso_en) values ($1, 'fuga@x.test', 'FUGA persona', $1, true, false, now())`, [X]);
await q(`insert into perfiles(id, email, nombre, rol_id, activo, admin_plataforma, primer_ingreso_en) values ($1, 'jefe@x.test', 'Jefe', $2, true, true, now())`, [JEFE, X]);

const cols = await q(`select c.relname tabla, a.attname col, format_type(a.atttypid, a.atttypmod) tipo, a.attnotnull obligatoria,
    (select array_agg(e.enumlabel order by e.enumsortorder) from pg_enum e where e.enumtypid = a.atttypid) enumvals
  from pg_class c join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
  where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and a.attgenerated = '' and a.attidentity = '' and a.attname <> 'workspace_id'
    and exists (select 1 from pg_attribute w where w.attrelid = c.oid and w.attname = 'workspace_id')`);
const tablas = [...new Set(cols.map((c) => c.tabla as string))].filter((t) => !["workspace_miembros", "workspace_archivos", "roles"].includes(t)).sort();
const opciones = new Map<string, string>(); // «tabla.col» → el primer valor que acepta su CHECK
for (const k of await q(`select c.relname tabla, pg_get_constraintdef(k.oid) def from pg_constraint k join pg_class c on c.oid = k.conrelid where k.contype = 'c'`)) {
  const m = String(k.def).match(/\(?"?(\w+)"?\)?(?:::text)? = ANY \(+ARRAY\['([^']*)'/);
  if (m) opciones.set(`${k.tabla}.${m[1]}`, m[2]);
}
function valor(c: any): string {
  const t = c.tipo as string;
  const op = opciones.get(`${c.tabla}.${c.col}`);
  if (c.enumvals) return `'${c.enumvals[0]}'`;
  if (op !== undefined) return `'${op}'`;
  if (t.endsWith("[]")) return `'{}'`;
  if (t === "uuid") return `'${X}'`;
  if (/^(integer|bigint|real|double)/.test(t)) return /anio|ano|año/.test(c.col) ? "2026" : /mes$/.test(c.col) ? "12" : "987654";
  if (t === "smallint") return "12";
  if (/^numeric/.test(t)) { const m = t.match(/\((\d+),(\d+)\)/); return m && Number(m[1]) - Number(m[2]) < 6 ? "1" : "987654"; }
  if (t === "boolean") return /archivad|elimin|anulad|borrad|oculta/.test(c.col) ? "false" : "true";
  if (t === "date") return `'2026-12-20'`;
  if (/^timestamp/.test(t)) return /archivad|elimin|anulad|borrad/.test(c.col) && !c.obligatoria ? "null" : `'2026-12-20T15:00:00Z'`;
  if (/^time/.test(t)) return `'10:00'`;
  if (/^jsonb?$/.test(t)) return `'{}'`;
  if (/pais/.test(c.col)) return `'PA'`;
  if (/moneda/.test(c.col)) return `'USD'`;
  return `'FUGA ${c.tabla}'`;
}
await db.exec("set session_replication_role = replica");
const vacias: string[] = [];
for (const t of tablas) {
  const mias = cols.filter((c) => c.tabla === t);
  const insertar = (cs: any[]) => q(`insert into "${t}" (workspace_id${cs.map((c) => `, "${c.col}"`).join("")}) values ('${E1}'${cs.map((c) => `, ${valor(c)}`).join("")})`);
  let error = "";
  for (let i = 0; i < 12; i++) {
    try { await insertar(i < 9 ? mias : mias.filter((c) => c.obligatoria)); error = ""; break; } catch (e) {
      error = (e as Error).message;
      // Un CHECK de más de una columna no se puede adivinar: se quita solo ese (en esta base desechable).
      const m = error.match(/violates check constraint "([^"]+)"/);
      if (m) await db.exec(`alter table "${t}" drop constraint "${m[1]}"`);
    }
  }
  // Algunas ya traen su fila de las migraciones (configuración del Espacio 1): sirve esa.
  if (/duplicate key/.test(error) && (await q(`select 1 from "${t}" where workspace_id = '${E1}' limit 1`)).length) error = "";
  if (error) vacias.push(`${t}: ${error}`);
}
await db.exec("set session_replication_role = origin");
veredicto("El Espacio 1 queda lleno: una fila marcada en cada tabla", vacias, `${tablas.length} tablas`);
const huella = async () => {
  const h = new Map<string, string>();
  for (const t of [...tablas, "roles", "workspace_miembros"]) h.set(t, (await q(`select count(*) || ':' || coalesce(md5(string_agg(t::text, '|' order by t::text)), '') h from "${t}" t where workspace_id = $1`, [E1]))[0].h);
  h.set("perfiles", (await q(`select md5(t::text) h from perfiles t where id = $1`, [X]))[0].h);
  h.set("permisos_rol", (await q(`select count(*) || md5(string_agg(t::text, '|' order by t::text)) h from permisos_rol t where rol_id = $1`, [X]))[0].h);
  h.set("cuenta", (await q(`select md5(t::text) h from auth.users t where id = $1`, [X]))[0].h);
  return h;
};
const distintas = (a: Map<string, string>, b: Map<string, string>) => [...a].filter(([k, v]) => b.get(k) !== v).map(([k]) => k);

// ───────── La app
const pedidasAlAlmacen: string[] = [];
const { servidor } = await crearServidor(db, { log: join(SALIDA, "base.log"), clave: CLAVE, espacios: true, puertoAnunciado: PUERTO_COMPILADO });
servidor.prependListener("request", (r) => { if (r.url?.startsWith("/storage/")) pedidasAlAlmacen.push(`${r.method} ${decodeURIComponent(r.url)}`); });
await new Promise<void>((ok) => servidor.listen(PUERTO_BASE, "127.0.0.1", ok));
// El Espacio 1 tiene TODAS sus conexiones puestas en el servidor, como en Vercel, y cada clave lleva la marca: si el espacio nuevo usara una, saldría a internet (queda anotado) o se vería.
const delUno: Record<string, string> = {};
if (!PARTE.startsWith("control"))
  for (const s of SERVICIOS_CONEXION) for (const c of s.campos) delUno[variableDe(c.variable, s.repetible === "pais" ? "PA" : s.repetible === "numero" ? "50761234567" : "UNO")] =
    c.formato === "dominio-shopify" ? "tienda-del-uno.myshopify.com" : c.formato === "clave" ? `FUGA-${c.variable.replace(/\W/g, "")}-987654` : c.formato === "telefono" ? "+50761234567" : c.formato === "numeros" ? "987654" : c.formato === "texto" ? "FUGA empresa" : "fuga@x.test";
const arrancar = (puerto: number, otras: Record<string, string> = {}) => spawn(process.execPath, ["--require", join(RAIZ, "scripts/multiespacio/solo-local.cjs"), "node_modules/next/dist/bin/next", "start", "-p", String(puerto), "-H", "127.0.0.1"], {
  cwd: RAIZ,
  env: { ...process.env, ...delUno, INTEGRACIONES_TOKEN_KEY: "ab".repeat(32), CRON_SECRET: "secreto-de-la-prueba-de-crons", NEXT_PUBLIC_SUPABASE_URL: `http://127.0.0.1:${PUERTO_COMPILADO}`, PUERTO_BASE: String(PUERTO_BASE), NEXT_PUBLIC_SUPABASE_ANON_KEY: CLAVE, SUPABASE_SERVICE_ROLE_KEY: CLAVE, MULTIESPACIO_ACTIVO: "1", MULTIESPACIO_CREAR: "1", SALIDAS_LOG: join(SALIDA, "salidas.log"), NEXT_TELEMETRY_DISABLED: "1", ...otras },
});
const next = arrancar(PUERTO);
const registro: string[] = [];
for (const s of [next.stdout, next.stderr]) s.on("data", (d) => { registro.push(String(d)); appendFileSync(join(SALIDA, "next.log"), d); });
const terminar = (codigo: number) => { next.kill(); servidor.close(); process.exit(codigo); };
process.on("uncaughtException", (e) => { console.error(e); terminar(2); });
process.on("unhandledRejection", (e) => { console.error(e); terminar(2); });
for (let i = 0; ; i++) {
  if (await fetch(`${APP}/login`).then((r) => r.ok, () => false)) break;
  if (i > 60) throw new Error("La app no arrancó");
  await new Promise((r) => setTimeout(r, 500));
}
paso("app arriba");

const galleta = (id: string, email: string, espacio?: string) => { const c = cookieSesion(`http://127.0.0.1:${PUERTO_COMPILADO}`, { id, email }); return `${c.name}=${c.value}${espacio ? `; espacio_actual=${espacio}` : ""}`; };
let ESPERA = 60_000;
const pedir = async (ruta: string, cookie: string, init: RequestInit = {}) => {
  try {
    const r = await fetch(`${APP}${ruta}`, { redirect: "manual", signal: AbortSignal.timeout(ESPERA), ...init, headers: { cookie, ...(init.headers as Record<string, string>) } });
    return { estado: r.status, a: r.headers.get("location") ?? "", cuerpo: await r.text(), galletas: r.headers.getSetCookie() };
  } catch (e) { return { estado: 0, a: "", cuerpo: String(e), galletas: [] as string[] }; }
};
async function porTandas<T, R>(l: T[], n: number, f: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(l.length);
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < l.length) { const k = i++; out[k] = await f(l[k]); } }));
  return out;
}

// Todas las acciones del servidor de la compilación, con una página que las sirve.
const manifiesto = JSON.parse(readFileSync(join(RAIZ, ".next/server/server-reference-manifest.json"), "utf8")).node as Record<string, { workers: Record<string, unknown>; exportedName?: string; filename?: string }>;
const rutaDeWorker = (w: string) => w.replace(/^app/, "").replace(/\/page$/, "").replace(/\/\([^)]+\)/g, "").replace(/\[+[^\]]+\]+/g, X) || "/";
// Las que solo usa una ruta de API no se pueden llamar como acción (Next contesta 404): se prueban por su ruta.
const acciones = Object.entries(manifiesto).filter(([, a]) => Object.keys(a.workers).some((w) => w.endsWith("/page"))).map(([id, a]) => ({ id, nombre: `${a.filename ?? ""}#${a.exportedName ?? id.slice(0, 8)}`, ruta: rutaDeWorker(Object.keys(a.workers).filter((w) => w.endsWith("/page"))[0] ?? Object.keys(a.workers)[0]) }));
const llamar = (accion: { id: string; ruta: string }, cookie: string, args: unknown[] | FormData) =>
  pedir(accion.ruta, cookie, { method: "POST", headers: { "next-action": accion.id, origin: APP, accept: "text/x-component", ...(args instanceof FormData ? {} : { "content-type": "text/plain;charset=UTF-8" }) }, body: args instanceof FormData ? args : JSON.stringify(args) });
const accion = (nombre: string) => acciones.find((a) => a.nombre.endsWith(`#${nombre}`))!;

// ───────── Crear el espacio nuevo desde la app, y meter a la persona
const deUno = galleta(X, "fuga@x.test");
const deJefe = galleta(JEFE, "jefe@x.test");
const creado = await llamar(accion("crearEspacio"), deJefe, ["Espacio nuevo"]);
const E2 = (await q(`select id from workspaces where nombre = 'Espacio nuevo'`))[0]?.id as string;
veredicto("Quien administra la plataforma crea el espacio desde la app", E2 ? [] : [`${creado.estado} ${creado.cuerpo.slice(0, 300)}`]);
if (!E2) terminar(1);
const conDatos: string[] = [];
for (const t of tablas) if ((await q(`select 1 from "${t}" where workspace_id = $1 limit 1`, [E2])).length) conDatos.push(t);
veredicto("Nace vacío: ninguna tabla tiene filas suyas", conDatos);
const rolDos = (await q(`select id from roles where workspace_id = $1`, [E2]))[0].id;
await q(`insert into perfiles(id, email, nombre, activo, primer_ingreso_en) values ($1, 'dos@x.test', 'Persona Dos', true, now()), ($2, 'nadie@x.test', 'Persona Nadie', true, now())`, [DOS, NADIE]);
await q(`delete from workspace_miembros where perfil_id in ($1, $2)`, [DOS, NADIE]);
const metido = await llamar(accion("guardarMiembro"), deJefe, [E2, DOS, true, rolDos]);
veredicto("Y mete a una persona en él, con el rol de ese espacio", (await q(`select 1 from workspace_miembros where workspace_id = $1 and perfil_id = $2 and activo and rol_id = $3`, [E2, DOS, rolDos])).length ? [] : [metido.cuerpo.slice(0, 300)]);

// ───────── Las pantallas
const caminar = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? caminar(join(d, f.name)) : [join(d, f.name)]));
const aRuta = (f: string) => "/" + relative(join(RAIZ, "src/app"), f).split(sep).slice(0, -1).filter((p) => !/^\(.*\)$/.test(p)).map((p) => (p.startsWith("[") ? X : p)).join("/");
const archivos = caminar(join(RAIZ, "src/app"));
const paginas = [...new Set(archivos.filter((f) => /[\\/]page\.tsx$/.test(f)).map(aRuta))].sort();
const apis = [...new Set(archivos.filter((f) => /[\\/]route\.ts$/.test(f)).map(aRuta))].sort();
const antes = await huella();
const deDos = galleta(DOS, "dos@x.test");
const donde = (c: string) => { const m = c.match(MARCA)!; return c.slice(Math.max(0, m.index! - 70), m.index! + 50).replace(/\s+/g, " "); };
const esError = (r: { estado: number; cuerpo: string }) => r.estado === 0 || r.estado >= 500 || (r.estado === 200 && /__next_error__|data-dgst="\d+"|\$RX\("[^"]+","\d+/.test(r.cuerpo));

// El cambio del día (también el del Banco Central de Venezuela) y el buscador de ciudades son públicos y van sin clave. A Monday sale una vez, con la clave que el propio espacio nuevo escribe en «conexiones».
const PUBLICAS = ["open.er-api.com", "geocoding-api.open-meteo.com", "www.bcv.org.ve", ...(PARTE === "todo" ? ["api.monday.com"] : [])];
const salidas = () => (existsSync(join(SALIDA, "salidas.log")) ? [...new Set(readFileSync(join(SALIDA, "salidas.log"), "utf8").trim().split("\n"))].filter((h) => h && !PUBLICAS.includes(h)) : []);
let vistas: any[] = [], deApi: any[] = [];
const errores = () => { const l = registro.join(""); return [...new Set(l.match(/sin espacio de trabajo[^\n]*/g) ?? [])]; };
if (toca("ver")) {
paso(`pantallas del espacio nuevo (${paginas.length} páginas y ${apis.length} rutas de API)`);
vistas = await porTandas(paginas, 4, async (r) => ({ r, ...(await pedir(r, deDos)) }));
deApi = await porTandas(apis, 4, async (r) => ({ r, ...(await pedir(r, deDos)) }));
// Las lecturas que la pantalla pide sola (chat, pedido, comprobantes…) entran por una sola ruta, con los ids del Espacio 1.
const lecturas = [...readFileSync(join(RAIZ, "src/app/api/lecturas/route.ts"), "utf8").match(/const LECTURAS = \{([\s\S]*?)\n\};/)![1].matchAll(/^  (\w+)(?=[:,])/gm)].map((m) => m[1]);
for (const con of [[X], [X, X], ["PA", X], [X, "PA", X]])
  deApi.push(...(await porTandas(lecturas, 4, async (que) => ({ r: `/api/lecturas (${que})`, ...(await pedir("/api/lecturas", deDos, { method: "POST", headers: { origin: APP, "content-type": "application/json" }, body: JSON.stringify({ que, con }) })) }))));
veredicto("VER: ninguna pantalla muestra nada del Espacio 1", vistas.filter((v) => MARCA.test(v.cuerpo)).map((v) => `${v.r}: …${donde(v.cuerpo)}…`), `${vistas.filter((v) => v.estado === 200).length} abiertas, ${vistas.filter((v) => v.estado >= 300 && v.estado < 400).length} llevan a otra, ${vistas.filter((v) => v.estado === 404).length} «no existe»`);
// Lo que no sale de la base: los textos del propio programa que nombran tiendas o personas de la empresa del Espacio 1.
// Una clave de datos del programa («"clicksi":0») no es información: es el nombre de un campo.
const nombran = vistas.map((v) => ({ r: v.r, n: [...new Set(vecesQueNombra(v.cuerpo).filter((m) => !/^\\?":/.test(v.cuerpo.slice(m.donde + m.nombre.length))).map((m) => `${m.nombre}: «${v.cuerpo.slice(Math.max(0, m.donde - 50), m.donde + 40).replace(/\s+/g, " ")}»`))] })).filter((x) => x.n.length);
writeFileSync(join(SALIDA, "nombres.json"), JSON.stringify(nombran, null, 1));
veredicto("VER: ninguna pantalla nombra tiendas ni personas de la empresa del Espacio 1", nombran.map((x) => `${x.r}: ${x.n.length} veces, p. ej. ${x.n[0]}`));
veredicto("VER: ninguna ruta de API ni exportación trae nada del Espacio 1", deApi.filter((v) => MARCA.test(v.cuerpo)).map((v) => `${v.r}: …${donde(v.cuerpo)}…`), `${apis.length} rutas y ${lecturas.length} lecturas; ${deApi.filter((v) => v.estado === 200).length} respuestas con 200`);
veredicto("Las pantallas abren en un espacio vacío, sin errores", vistas.filter(esError).map((v) => `${v.r}: ${v.estado}`));
veredicto("Ninguna consulta de quien es del espacio llegó sin espacio", errores());
veredicto("Mirar no cambió nada del Espacio 1", distintas(antes, await huella()));
veredicto("CONEXIONES: con todas las claves del Espacio 1 puestas, mirar no llamó a ningún servicio de fuera", salidas());
}
if (toca("colarse")) {
paso("intentos de colarse");
const trucada = await porTandas(paginas, 4, async (r) => ({ r, ...(await pedir(r, galleta(DOS, "dos@x.test", E1))) }));
veredicto("Cambiando a mano la cookie del espacio tampoco", trucada.filter((v) => MARCA.test(v.cuerpo)).map((v) => v.r));
const sinEspacio = await porTandas([...paginas, ...apis], 4, async (r) => ({ r, ...(await pedir(r, galleta(NADIE, "nadie@x.test", E1))) }));
veredicto("Una persona sin espacio no ve nada", sinEspacio.filter((v) => MARCA.test(v.cuerpo)).map((v) => v.r), [...new Set(sinEspacio.map((v) => v.estado))].sort().map((e) => `${sinEspacio.filter((v) => v.estado === e).length} con ${e}`).join(", "));
const cambio = await llamar(accion("cambiarEspacio"), deDos, [E1]);
const inventado = await llamar(accion("cambiarEspacio"), deDos, ["00000000-0000-4000-8000-00000000dead"]);
const limpio = (s: string) => s.replace(/"b":"[^"]+"|"?\$?[0-9a-f]{20,}"?/g, "");
veredicto("Pedir pasar al Espacio 1 falla, y contesta igual que con uno que no existe", cambio.galletas.some((g) => g.startsWith("espacio_actual")) || limpio(cambio.cuerpo) !== limpio(inventado.cuerpo) ? [cambio.cuerpo.slice(0, 200), inventado.cuerpo.slice(0, 200)] : []);

veredicto("Intentar colarse no cambió nada del Espacio 1", distintas(antes, await huella()));
}

const favorito = (href: string) => q(`select workspace_id w from favoritos_nav where href = $1 order by 1`, [href]).then((f) => f.map((x) => x.w));
if (toca("pestanas")) {
paso("dos pestañas, cada una en un espacio");
// La misma persona (quien administra la plataforma está en los dos), guardando un acceso rápido.
const guardar = (href: string, cookie: string, pagina?: string) => { const a = accion("alternarFavorito"); return pedir("/ayuda", cookie, { method: "POST", headers: { "next-action": a.id, origin: APP, accept: "text/x-component", "content-type": "text/plain;charset=UTF-8", ...(pagina ? { "x-espacio-pagina": pagina } : {}) }, body: JSON.stringify([href, true]) }); };
const enDos = galleta(JEFE, "jefe@x.test", E2);
const frenada = await guardar("/p-vieja", enDos, E1);
veredicto("PESTAÑAS: la del espacio anterior no guarda, y dice por qué", frenada.estado === 409 && /otro espacio/.test(frenada.cuerpo) && !(await favorito("/p-vieja")).length ? [] : [`${frenada.estado} ${frenada.cuerpo.slice(0, 200)}`, ...(await favorito("/p-vieja"))]);
// Sin cookie (o con una de un espacio del que ya no es miembro) el middleware no sabe cuál es: lo frena el servidor con el espacio real.
const sinCookie = await guardar("/p-sin-cookie", galleta(JEFE, "jefe@x.test"), E2), quitado = await guardar("/p-quitado", galleta(X, "fuga@x.test", E2), E2);
veredicto("PESTAÑAS: tampoco sin cookie, ni de un espacio del que ya no es miembro", [...(await favorito("/p-sin-cookie")), ...(await favorito("/p-quitado"))], `${sinCookie.estado} y ${quitado.estado}`);
await guardar("/p-uno", galleta(JEFE, "jefe@x.test", E1), E1);
await guardar("/p-dos", enDos, E2);
veredicto("PESTAÑAS: la del espacio actual sí guarda, en el suyo", (await favorito("/p-uno")).join() === E1 && (await favorito("/p-dos")).join() === E2 ? [] : [JSON.stringify([await favorito("/p-uno"), await favorito("/p-dos")])]);

const { chromium } = await import("playwright");
const navegador = await chromium.launch({ channel: "chrome" });
const contexto = await navegador.newContext({ viewport: { width: 1280, height: 800 } });
await contexto.addCookies(deJefe.split("; ").map((c) => ({ name: c.slice(0, c.indexOf("=")), value: c.slice(c.indexOf("=") + 1), url: APP })));
const vieja = await contexto.newPage(), otra = await contexto.newPage();
const franja = vieja.getByRole("alert").filter({ hasText: "Esta pestaña es de" });
await vieja.goto(`${APP}/ayuda`); await otra.goto(`${APP}/ayuda`);
await otra.waitForTimeout(1500);
const antesDeCambiar = await franja.count();
await otra.getByRole("button", { name: /^Espacio de trabajo/ }).click();
await otra.getByRole("menuitemradio", { name: "Espacio nuevo" }).click();
await otra.getByRole("button", { name: /^Espacio de trabajo: Espacio nuevo/ }).waitFor({ timeout: 30_000 });
const avisa = await franja.waitFor({ timeout: 8000 }).then(() => true, () => false);
await vieja.screenshot({ path: join(SALIDA, "pestana-vieja.png") });
const desde = (hoja: typeof vieja, href: string) => hoja.evaluate(async ([id, h]) => (await fetch("/ayuda", { method: "POST", headers: { "next-action": id, accept: "text/x-component", "content-type": "text/plain;charset=UTF-8" }, body: JSON.stringify([h, true]) })).status, [accion("alternarFavorito").id, href]);
const estadoVieja = await desde(vieja, "/n-vieja"), estadoOtra = await desde(otra, "/n-otra");
veredicto("NAVEGADOR: al cambiar de espacio, la otra pestaña avisa (y antes no)", avisa && antesDeCambiar === 0 ? [] : [`avisa=${avisa} antes=${antesDeCambiar}`]);
veredicto("NAVEGADOR: la pestaña vieja no guarda y la nueva sí, en su espacio", estadoVieja === 409 && !(await favorito("/n-vieja")).length && (await favorito("/n-otra")).join() === E2 ? [] : [`${estadoVieja} ${estadoOtra} ${await favorito("/n-vieja")} | ${await favorito("/n-otra")}`]);
// Un enlace del menú en la pestaña vieja: recarga entera, ya en el espacio de ahora y sin la franja.
await vieja.locator('a[href="/configuracion"], a[href="/usuarios"], a[href="/novedades"], a[href="/tareas"]').first().click();
const pasada = await vieja.getByRole("button", { name: /^Espacio de trabajo: Espacio nuevo/ }).waitFor({ timeout: 30_000 }).then(() => true, () => false);
await vieja.waitForTimeout(1000);
await vieja.screenshot({ path: join(SALIDA, "pestana-vieja-despues.png") });
veredicto("NAVEGADOR: al seguir navegando queda en el espacio actual, sin la franja", pasada && (await franja.count()) === 0 ? [] : [`pasada=${pasada} franja=${await franja.count()} ${vieja.url()}`]);
await navegador.close();
}

if (toca("apagado")) {
paso("la variable MULTIESPACIO_ACTIVO borrada, con dos espacios en uso");
next.kill();
await new Promise((r) => setTimeout(r, 1500));
const sinVariable = arrancar(PUERTO, { MULTIESPACIO_ACTIVO: "", MULTIESPACIO_CREAR: "" });
for (const f of [sinVariable.stdout, sinVariable.stderr]) f.on("data", (d) => appendFileSync(join(SALIDA, "next.log"), d));
process.on("exit", () => sinVariable.kill());
for (let i = 0; i < 60 && !(await fetch(`${APP}/login`).then((r) => r.ok, () => false)); i++) await new Promise((r) => setTimeout(r, 500));
const suyas = await porTandas([...paginas, ...apis], 4, async (r) => ({ r, ...(await pedir(r, galleta(DOS, "dos@x.test", E1))) }));
veredicto("APAGADO: quien es de otro espacio no ve nada del Espacio 1", suyas.filter((v) => MARCA.test(v.cuerpo)).map((v) => `${v.r}: …${donde(v.cuerpo)}…`), [...new Set(suyas.map((v) => v.estado))].sort().map((e) => `${suyas.filter((v) => v.estado === e).length} con ${e}`).join(", "));
writeFileSync(join(SALIDA, "apagado.json"), JSON.stringify(suyas.filter((v) => v.estado >= 500).map((v) => [v.r, v.cuerpo.slice(0, 300)])));
await llamar(accion("alternarFavorito"), galleta(DOS, "dos@x.test", E1), ["/a-dos", true]);
veredicto("APAGADO: ni guarda", await favorito("/a-dos"));
// Con una de cada cuatro pantallas alcanza: es el control de que Ecomfive no se queda sin lo suyo.
const delJefe = await porTandas(paginas.filter((_, i) => i % 4 === 0), 4, async (r) => ({ r, ...(await pedir(r, deJefe)) }));
veredicto("APAGADO: Ecomfive sigue trabajando y viendo lo suyo", delJefe.filter((v) => v.estado === 200 && MARCA.test(v.cuerpo)).length > 20 ? [] : [`solo ${delJefe.filter((v) => MARCA.test(v.cuerpo)).length} pantallas con datos`], `${delJefe.filter((v) => MARCA.test(v.cuerpo)).length} pantallas con sus datos, ${delJefe.filter((v) => v.estado === 200).length} abiertas, ${delJefe.filter((v) => v.estado >= 500 || v.estado === 0).length} con error`);
await llamar(accion("alternarFavorito"), deJefe, ["/a-jefe", true]);
veredicto("APAGADO: y guardando", (await favorito("/a-jefe")).join() === E1 ? [] : [String(await favorito("/a-jefe"))]);
sinVariable.kill();
}

if (toca("conexiones")) {
paso("las conexiones propias del espacio nuevo");
// Las conexiones propias: quien administra el espacio nuevo pone las suyas; quedan cifradas, no vuelven a salir, no se ven desde el Espacio 1 y el Espacio 1 no las puede cambiar.
const SUYA = "clave-secreta-del-dos-0123456789";
const guardada = await llamar(accion("guardarConexion"), deDos, ["giphy", "", { GIPHY_API_KEY: SUYA }]);
const fila = (await q(`select workspace_id, valor_cifrado from espacio_conexiones where variable = 'GIPHY_API_KEY' and workspace_id = $1`, [E2]))[0];
veredicto("CONEXIONES: el espacio nuevo guarda la suya, cifrada", fila && !fila.valor_cifrado.includes(SUYA) && !guardada.cuerpo.includes(SUYA) ? [] : [`${guardada.estado} ${guardada.cuerpo.slice(0, 300)}`]);
const suPantalla = await pedir("/conexiones", deDos), laDelUno = await pedir("/conexiones", deUno);
veredicto("CONEXIONES: la pantalla dice que está, sin enseñar la clave", suPantalla.estado === 200 && /Giphy/.test(suPantalla.cuerpo) && /Conectado/.test(suPantalla.cuerpo) && !suPantalla.cuerpo.includes(SUYA) && !MARCA.test(suPantalla.cuerpo) ? [] : [`${suPantalla.estado}`]);
veredicto("CONEXIONES: el Espacio 1 no ve las del nuevo", laDelUno.estado === 200 && !/Giphy/.test(laDelUno.cuerpo) && !laDelUno.cuerpo.includes(SUYA) ? [] : [`${laDelUno.estado}`]);
// CAPTURA=1: además, fotos de la pantalla de Conexiones (con el Chrome del equipo) en la carpeta del informe.
if (process.env.CAPTURA) {
  const { chromium } = await import("playwright");
  const navegador = await chromium.launch({ channel: "chrome" });
  for (const [nombre, ancho] of [["escritorio", 1280], ["celular", 390]] as const) {
    const contexto = await navegador.newContext({ viewport: { width: ancho, height: 900 } });
    await contexto.addCookies(deDos.split("; ").map((c) => ({ name: c.slice(0, c.indexOf("=")), value: c.slice(c.indexOf("=") + 1), url: APP })));
    const hoja = await contexto.newPage();
    await hoja.goto(`${APP}/conexiones`, { waitUntil: "domcontentloaded" });
    await hoja.waitForTimeout(3000);
    await hoja.getByRole("button", { name: "Conectar", exact: true }).first().click({ timeout: 8000 }).catch(() => {});
    await hoja.screenshot({ path: join(SALIDA, `conexiones-${nombre}.png`) });
    await hoja.getByRole("tab", { name: /Tareas/ }).click({ timeout: 8000 }).catch(() => {});
    await hoja.screenshot({ path: join(SALIDA, `tareas-${nombre}.png`) });
  }
  await navegador.close();
}
await llamar(accion("quitarConexion"), deUno, ["giphy", ""]);
await llamar(accion("guardarConexion"), deUno, ["giphy", "", { GIPHY_API_KEY: "cambiada-por-el-uno" }]);
await llamar(accion("guardarConexion"), galleta(NADIE, "nadie@x.test", E2), ["giphy", "", { GIPHY_API_KEY: "cambiada-por-nadie" }]);
const despuesDe = (await q(`select valor_cifrado from espacio_conexiones where variable = 'GIPHY_API_KEY' and workspace_id = $1`, [E2]))[0];
veredicto("CONEXIONES: ni el Espacio 1 ni alguien sin espacio la cambian ni la quitan", despuesDe?.valor_cifrado === fila?.valor_cifrado ? [] : ["cambió"]);
const ajena = await llamar(accion("guardarConexion"), deDos, ["shopify", "Robada", { "SHOPIFY_{X}_DOMINIO": "tienda-del-uno.myshopify.com", "SHOPIFY_{X}_CLIENT_ID": "abcd1234", "SHOPIFY_{X}_CLIENT_SECRET": "abcd1234abcd" }]);
const elNumero = await llamar(accion("guardarConexion"), deDos, ["whatsapp", "50761234567", { "D360_API_KEY_{X}": "abcd1234abcd" }]);
veredicto("CONEXIONES: no puede quedarse con la tienda ni el número del Espacio 1, y no se le dice de quién son", [ajena, elNumero].filter((r) => !/ya está conectado al sistema/.test(r.cuerpo) || MARCA.test(r.cuerpo)).map((r) => r.cuerpo.slice(0, 300)));
const mala = await llamar(accion("guardarConexion"), deDos, ["monday", "", { MONDAY_API_TOKEN: "una-clave-que-no-sirve" }]);
veredicto("CONEXIONES: una clave que la plataforma no acepta no se queda guardada", /No se guardó/.test(mala.cuerpo) && !(await q(`select 1 from espacio_conexiones where variable = 'MONDAY_API_TOKEN' and workspace_id = $1`, [E2])).length ? [] : [mala.cuerpo.slice(0, 300)]);
veredicto("CONEXIONES: nada de esto cambió el Espacio 1", distintas(antes, await huella()));
}

// ───────── Las acciones: a cada una se le pasan los ids del Espacio 1 de las formas en que las llama la app
const formulario = (args = '["$K1"]') => {
  const f = new FormData();
  for (const k of ["id", "perfil_id", "usuario_id", "producto_id", "compra_id", "pedido_id", "rol_id", "cuenta_id", "tienda_id", "bodega_id"]) f.append(`1_${k}`, X);
  for (const k of ["nombre", "email", "motivo", "estado", "valor", "clave"]) f.append(`1_${k}`, "ATAQUE");
  f.append("0", args);
  return f;
};
const objeto = { id: X, ids: [X], perfilId: X, usuarioId: X, productoId: X, compraId: X, pedidoId: X, rolId: X, cuentaId: X, tiendaId: X, bodegaId: X, workspace_id: E1, nombre: "ATAQUE", motivo: "ATAQUE", estado: "ATAQUE" };
const todas: (() => unknown[] | FormData)[] = [() => [X, X, X, X], () => [X, "ATAQUE", "ATAQUE"], () => [X, true, null], () => [X, objeto], () => [objeto], () => [[X]], () => [X, [X]], () => ["PA", X, "ATAQUE"], () => formulario(), () => formulario('[null,"$K1"]')];
// SOLO_FORMA=9: repetir con una sola de las formas (para probar una nueva sin correr todo).
const formas = process.env.SOLO_FORMA ? [todas[Number(process.env.SOLO_FORMA)]] : todas;
/**
 * Entre 1.154 acciones hay algunas que le quitan a quien ataca su propio rol, sus permisos o su cuenta: sin esto, de ahí en adelante todo contestaría «No tienes acceso» y la
 * prueba pasaría sin haber probado nada.
 */
async function devolverAcceso(id: string, espacio: string, rol: string) {
  await db.transaction(async (tx: any) => {
    await tx.exec(`set local session authorization postgres; set local role none; set local session_replication_role = replica;
      insert into roles(id, nombre, workspace_id) values ('${rol}', 'Rol de quien ataca', '${espacio}') on conflict (id) do nothing;
      delete from permisos_afinados where rol_id = '${rol}'; delete from permisos_persona where perfil_id = '${id}'; delete from permisos_persona_afinados where perfil_id = '${id}';
      insert into permisos_rol(rol_id, modulo, solo_lectura) values ${MODULOS.map((m) => `('${rol}', '${m.clave}', false)`).join(",")} on conflict (rol_id, modulo) do update set solo_lectura = false;
      update perfiles set activo = true, rol_id = '${rol}', paises_permitidos = null, tiendas_permitidas = null where id = '${id}';
      insert into workspace_miembros(workspace_id, perfil_id, rol_id, activo) values ('${espacio}', '${id}', '${rol}', true) on conflict (workspace_id, perfil_id) do update set rol_id = excluded.rol_id, activo = true;`);
  });
}
const SIN_ACCESO = /No tienes acceso a este módulo|No tienes permiso para esto/g;
async function atacar(cookie: string, quien: [string, string, string], parte: number | null = null, basta: () => Promise<boolean> = async () => false) {
  const mal: string[] = [];
  const estados = new Map<number, number>();
  const llegan = new Set<string>(), perdidas = new Map<string, string>();
  const cortes = () => (registro.join("").match(SIN_ACCESO) ?? []).length;
  const antesDe = cortes();
  await porTandas(acciones.filter((_, i) => parte === null || i % 3 === parte), 6, async (a) => { if (await basta()) return; await devolverAcceso(...quien); for (const f of formas) {
    let r = await llamar(a, cookie, f());
    // Otra acción a la vez pudo quitarle el acceso: se le devuelve y se repite.
    if (r.estado === 500) { await devolverAcceso(...quien); r = await llamar(a, cookie, f()); }
    estados.set(r.estado, (estados.get(r.estado) ?? 0) + 1);
    // 200 y 303: la acción corrió. 500: corrió y se quejó de los datos o del permiso. Lo demás: la llamada no llegó a la acción.
    if ([200, 303, 500].includes(r.estado)) llegan.add(a.id);
    else perdidas.set(a.id, `${a.nombre} en ${a.ruta}: ${r.estado} ${r.cuerpo.slice(0, 120)}`);
    if (MARCA.test(r.cuerpo)) mal.push(`${a.nombre}: …${donde(r.cuerpo)}…`);
  } });
  await new Promise((r) => setTimeout(r, 300));
  return { sinAcceso: cortes() - antesDe, total: [...estados.values()].reduce((x, y) => x + y, 0), mal: [...new Set(mal)], estados: [...estados].sort().map(([e, n]) => `${n} con ${e}`).join(", "), sinLlegar: [...perdidas].filter(([id]) => !llegan.has(id)).map(([, x]) => x) };
}
if (toca("ataque")) {
paso(`ataque${trozo === null ? "" : ` (parte ${trozo + 1} de 3)`}: ${acciones.length} acciones × ${formas.length} formas`);
const previoAlmacen = pedidasAlAlmacen.length;
const ataque = await atacar(deDos, [DOS, E2, rolDos], trozo);
veredicto("ACCIONES: ninguna devuelve nada del Espacio 1", ataque.mal, ataque.estados);
veredicto("El ataque llegó a todas las acciones", ataque.sinLlegar);
veredicto("Y quien ataca conservó su acceso", ataque.sinAcceso > ataque.total * 0.02 ? [`${ataque.sinAcceso} de ${ataque.total} chocaron con un permiso`] : [], `${ataque.sinAcceso} de ${ataque.total} chocaron con un permiso`);
const despues = await huella();
veredicto("CAMBIAR y BORRAR: el Espacio 1 quedó idéntico, tabla por tabla", distintas(antes, despues), `${antes.size} comparadas`);
veredicto("ARCHIVOS: no se pidió ninguno del Espacio 1", pedidasAlAlmacen.filter((p) => /FUGA/.test(p)), `${pedidasAlAlmacen.length - previoAlmacen} peticiones al almacenamiento durante el ataque`);
veredicto("CONEXIONES: el espacio nuevo no llamó a ningún servicio de fuera", salidas());
}

// ───────── Control: la misma batería con alguien del Espacio 1 SÍ ve y SÍ cambia (si no, la prueba no probaría nada)
if (toca("control-ve")) {
paso("control con una persona del Espacio 1");
ESPERA = 10_000; // Con datos de mentira algunas pantallas del Espacio 1 insisten en llamar afuera (y aquí todo está cortado): no se esperan.
const propias = await porTandas(paginas, 4, async (r) => pedir(r, deUno));
const veMarca = propias.filter((v) => MARCA.test(v.cuerpo)).length;
veredicto("Control: a quien es del Espacio 1 sus pantallas sí le muestran la marca", veMarca > 250 ? [] : [`solo ${veMarca}`], `${veMarca} de ${paginas.length}`);
}
if (toca("control-cambia")) {
paso("control: la misma batería, con alguien del Espacio 1");
ESPERA = 10_000;
// Con que muerda en más de 20 tablas alcanza: se mira cada 30 acciones y se para ahí.
let vueltas = 0, mordio = false;
await atacar(deUno, [X, E1, X], null, async () => mordio || (++vueltas % 30 === 0 && (mordio = distintas(antes, await huella()).length > 20)));
const tocadas = distintas(antes, await huella());
veredicto("Control: a quien es del Espacio 1 la misma batería sí le cambia sus datos", tocadas.length > 20 ? [] : [`solo ${tocadas.length} tablas`], `${tocadas.length} tablas cambiadas tras ${vueltas} acciones`);
}

writeFileSync(join(SALIDA, "informe.json"), JSON.stringify({ paginas: vistas.map(({ r, estado, a }) => ({ r, estado, a })), apis: deApi.map(({ r, estado }) => ({ r, estado })), acciones: acciones.length }, null, 1));
paso(malas ? `${malas} comprobaciones fallaron` : "todo pasó");
terminar(malas ? 1 : 0);
