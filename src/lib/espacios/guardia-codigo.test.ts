// Reglas sobre el código, para que nada nuevo se salte los espacios sin que alguien lo vea.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { TAREAS_ESPACIO, esDeConexion } from "./catalogo-conexiones";
import { nombraAlPrincipal } from "./nombres-principal";

const RAIZ = process.cwd();
const caminar = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? caminar(join(d, f.name)) : [join(d, f.name)]));
const rel = (f: string) => relative(RAIZ, f).replaceAll("\\", "/");
const fuentes = caminar(join(RAIZ, "src")).filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f)).map((f) => ({ f: rel(f), t: readFileSync(f, "utf8") }));

const RUTA_SIN_PERSONA = /^src\/app\/api\/(cron\/.+|instagram\/webhook|shopify\/webhooks|whatsapp\/webhook|whatsapp\/360dialog\/.+|ventas\/chatmaid)\/route\.ts$/;

test("toda ruta sin persona (cron, webhook) dice en qué espacio trabaja", () => {
  const rutas = fuentes.filter((x) => RUTA_SIN_PERSONA.test(x.f));
  assert.ok(rutas.length >= 28);
  const bien = ({ f, t }: { f: string; t: string }) => {
    if (/export\s+(async\s+)?function\s+(GET|POST|PUT|PATCH|DELETE)\b/.test(t)) return false;
    // Un cron corre en cada espacio que lo tenga encendido, y lleva el nombre de su propia carpeta (con otro correría la tarea equivocada).
    const cron = /^src\/app\/api\/cron\/(.+)\/route\.ts$/.exec(f)?.[1];
    return cron ? t.includes(`export const GET = enCadaEspacio("${cron}", `) : /export const (GET|POST) = (enEspacioPrincipal|enEspacioDelAviso)\(/.test(t);
  };
  assert.deepEqual(rutas.filter((x) => !bien(x)).map((x) => x.f), []);
});

test("cada cron pertenece a una sola tarea de la pantalla de Conexiones", () => {
  const carpetas = readdirSync(join(RAIZ, "src/app/api/cron")).sort();
  assert.deepEqual(TAREAS_ESPACIO.flatMap((t) => t.crons).sort(), carpetas);
});

test("las claves de las conexiones se piden con `await credenciales()`, nunca con `process.env`", () => {
  // Leerlas del servidor le daría a un espacio nuevo las del Espacio 1. Aquí solo quien decide de quién son, y quien compara para que no se repitan.
  const DECIDEN = /^src\/lib\/espacios\/(credenciales|guardia-externa|rutas-sin-persona|conexiones-acciones|constantes)\.ts$/;
  const mal = fuentes.filter((x) => !DECIDEN.test(x.f)).flatMap((x) => [...x.t.matchAll(/^(?!\s*(?:\/\/|\*|\/\*)).*?process\.env\.(\w+)/gm)].filter((m) => esDeConexion(m[1])).map((m) => `${x.f}: ${m[1]}`));
  assert.deepEqual(mal, []);
  // Quien pasa el servidor entero: solo lo que es de la plataforma, igual para todos.
  const ENTERO = ["src/app/(app)/cierre-mes/quickbooks/page.tsx", "src/app/(app)/facturas-equipo/page.tsx", "src/app/api/quickbooks/conectar/route.ts", "src/app/api/quickbooks/retorno/route.ts", "src/lib/auth.ts", "src/lib/finanzas/facturas-gmail.ts", "src/lib/quickbooks/cliente.ts"];
  const pasan = fuentes.filter((x) => !DECIDEN.test(x.f) && /[(,]\s*process\.env\s*[,)]/.test(x.t.replace(/^\s*(\/\/|\*).*$/gm, ""))).map((x) => x.f).sort();
  assert.deepEqual(pasan, ENTERO);
  // Las que aceptan otras variables y por defecto usan las del servidor: hay que pasarles siempre las del espacio.
  const CON_DEFECTO = /(?<!function )\b(remitentesPermitidos|appsDeEntorno|clavesPropias360|clavesPropiasCortas360|numeroPrincipal360|numerosConClaveApi360|estadoClavesWebhook360)\(\)|(?<!function )\b(puerta360|claveWebhookParaVariable|esDelEquipo)\([^(),]*\)/;
  assert.deepEqual(fuentes.filter((x) => x.t.split("\n").some((l) => !/^\s*(\/\/|\*|\/\*)|export /.test(l) && CON_DEFECTO.test(l))).map((x) => x.f), []);
});

test("el cliente que ve TODOS los espacios solo se usa donde hace falta", () => {
  // El puente de videos: la llave de la computadora dice de quién es y en qué espacio trabaja; todo lo demás ya va dentro de ese espacio.
  const PERMITIDOS = ["src/app/(app)/espacios/page.tsx", "src/app/login/actions.ts", "src/lib/despacho/cuenta-repartidor.ts", "src/lib/espacios/acciones.ts", "src/lib/espacios/actual.ts", "src/lib/espacios/conexiones-acciones.ts", "src/lib/espacios/credenciales.ts", "src/lib/espacios/guardia-externa.ts", "src/lib/espacios/rutas-sin-persona.ts", "src/lib/proveedor/cuenta.ts", "src/lib/supabase/server.ts", "src/lib/ventas/cargar-mensajero.ts", "src/lib/videos/puente-servidor.ts"];
  assert.deepEqual(fuentes.filter((x) => /createServiceClientGlobal\s*\(/.test(x.t)).map((x) => x.f).sort(), PERMITIDOS);
});

test("el nombre de un espacio no se cambia desde la app", () => {
  // Decisión de Hernán (1 ene 2027): se cambia con un SQL pedido aquí, para que nadie lo modifique desde una pantalla.
  assert.deepEqual(fuentes.filter((x) => /from\("workspaces"\)\s*\.(update|upsert)\(/.test(x.t)).map((x) => x.f), []);
});

test("nadie arma otro cliente con la clave de servicio", () => {
  const arman = fuentes.filter((x) => /import \{[^}]*\bcreateClient\b[^}]*\} from "@supabase\/supabase-js"/.test(x.t)).map((x) => x.f).sort();
  assert.deepEqual(arman, ["src/lib/supabase/client.ts", "src/lib/supabase/server.ts"]); // el primero es el del navegador (llave pública)
  // Y nadie habla con la base por fuera del cliente.
  assert.deepEqual(fuentes.filter((x) => /["'`/]rest\/v1\//.test(x.t) && !x.f.startsWith("src/lib/espacios/")).map((x) => x.f), []);
});

test("lo que se guarda en la memoria del servidor lleva el espacio en la clave", () => {
  // Cachés revisadas una por una (22 dic 2026). Una nueva en el servidor: o lleva `prefijoDelEspacio()`, o se agrega aquí diciendo por qué no hace falta.
  const REVISADAS: Record<string, string> = {
    "src/app/(app)/crm-dropshippers/dato-actions.ts": "nombres de ciudades, de un servicio público",
    "src/app/(app)/extractos/def-movimientos.ts": "definición de columnas por país",
    "src/lib/af4/formato.ts": "formato de números",
    "src/lib/dia-panama.ts": "formato de fechas",
    "src/lib/finanzas/dias-habiles.ts": "feriados por año, calculados",
    "src/lib/espacios/actual.ts": "atada a la petición",
    "src/lib/espacios/credenciales.ts": "la clave es el id del espacio",
    "src/lib/llamadas/servidor.ts": "cada cuánto se pregunta por país; no guarda datos",
    "src/lib/tienda/escribir-shopify.ts": "ids de pedidos por dominio de la tienda; un dominio solo puede estar en un espacio",
    "src/lib/tienda/shopify-app.ts": "acceso por dominio y por las claves con que se consiguió: con otras claves se pide otro",
    "src/lib/tienda/por-atender-datos.ts": "por chat de una lista que ya se leyó con el espacio",
  };
  const servidor = fuentes.filter((x) => /\.ts$/.test(x.f) && !/^\s*["']use client["']/.test(x.t) && !x.f.startsWith("src/components/"));
  const con = servidor.filter((x) => /^(export )?(const|let) \w+(: [^=\n]+)? = new (Weak)?Map(<[\s\S]{0,200}?>)?\(\);/m.test(x.t));
  assert.ok(con.length >= 10);
  assert.deepEqual(con.filter((x) => !(x.f in REVISADAS) && !/prefijoDelEspacio\(\)/.test(x.t)).map((x) => x.f), []);
});

test("el arranque no carga la guardia en el entorno reducido (Edge) del middleware: no tiene `node:crypto` y la app no abriría", () => {
  const t = readFileSync(join(RAIZ, "src/instrumentation.ts"), "utf8");
  assert.ok(!/^import /m.test(t) && /if \(process\.env\.NEXT_RUNTIME === "nodejs"\) \{\s*const \{ instalarGuardiaExterna \} = await import\(/.test(t));
});

test("una tabla creada después de la 1208 se protege en su propia migración", () => {
  const dir = join(RAIZ, "supabase/migrations");
  const mal: string[] = [];
  for (const f of readdirSync(dir).filter((x) => /^\d{4}_.*\.sql$/.test(x) && Number(x.slice(0, 4)) > 1208)) {
    const t = readFileSync(join(dir, f), "utf8").replace(/--.*$/gm, "");
    for (const m of t.matchAll(/create table (?:if not exists )?(?:public\.)?"?(\w+)"?/gi)) if (!new RegExp(`espacio_proteger\\('${m[1]}'\\)`).test(t)) mal.push(`${f}: ${m[1]} — falta «select espacio_proteger('${m[1]}');»`);
  }
  assert.deepEqual(mal, []);
});

test("los textos de ayuda, cursos y novedades se piden con `ayudaDelEspacio()`: en otro espacio van sin nombrar al Espacio 1", () => {
  const TEXTOS = /import \{[^}]*\b(GUIAS|GLOSARIO|NOVEDADES|CURSOS|guiasPara|glosarioPara|novedadesPara|cursosPara)\b[^}]*\} from "[^"]*\/(contenido|cursos)"/;
  // Los tres primeros arman los textos; los demás usan solo títulos o claves de cursos y novedades (sin nombres: ver `espacio-sin-nombres.test.ts`).
  const PUEDEN = ["src/app/(app)/puestos/actions.ts", "src/lib/ayuda/ayuda-del-espacio.ts", "src/lib/ayuda/manuales-borrador.ts", "src/lib/ayuda/novedades-actions.ts", "src/lib/puestos/datos.ts"];
  assert.deepEqual(fuentes.filter((x) => TEXTOS.test(x.t)).map((x) => x.f).sort(), PUEDEN);
});

test("una pantalla que nombra a una tienda o a una persona del Espacio 1 pregunta antes en qué espacio está", () => {
  const sinComentarios = (t: string) => t.replace(/\{?\/\*[\s\S]*?\*\/\}?/g, "").replace(/(^|\s)\/\/.*$/gm, "");
  // Ahí el nombre es solo de una variable del código.
  const REVISADAS = ["src/app/(app)/compras/tablero-chin/page.tsx"];
  const mal = fuentes
    .filter((x) => x.f.endsWith(".tsx") && !/useListasEspacio|esEspacioPrincipal|listasDelEspacio|principal: boolean/.test(x.t))
    .filter((x) => nombraAlPrincipal(sinComentarios(x.t)))
    .map((x) => x.f);
  assert.deepEqual(mal, REVISADAS);
});
