// Reglas sobre el código, para que nada nuevo se salte los espacios sin que alguien lo vea.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";

const RAIZ = process.cwd();
const caminar = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? caminar(join(d, f.name)) : [join(d, f.name)]));
const rel = (f: string) => relative(RAIZ, f).replaceAll("\\", "/");
const fuentes = caminar(join(RAIZ, "src")).filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f)).map((f) => ({ f: rel(f), t: readFileSync(f, "utf8") }));

test("toda ruta sin persona (cron, webhook) trabaja en el Espacio 1 con `enEspacioPrincipal`", () => {
  const SIN_PERSONA = /^src\/app\/api\/(cron\/.+|instagram\/webhook|shopify\/webhooks|whatsapp\/webhook|whatsapp\/360dialog\/.+|ventas\/chatmaid)\/route\.ts$/;
  const rutas = fuentes.filter((x) => SIN_PERSONA.test(x.f));
  assert.ok(rutas.length >= 28);
  const mal = rutas.filter((x) => /export\s+(async\s+)?function\s+(GET|POST|PUT|PATCH|DELETE)\b/.test(x.t) || !/export const (GET|POST) = enEspacioPrincipal\(/.test(x.t));
  assert.deepEqual(mal.map((x) => x.f), []);
});

test("el cliente que ve TODOS los espacios solo se usa donde hace falta", () => {
  const PERMITIDOS = ["src/app/(app)/espacios/page.tsx", "src/app/login/actions.ts", "src/lib/despacho/cuenta-repartidor.ts", "src/lib/espacios/acciones.ts", "src/lib/espacios/actual.ts", "src/lib/proveedor/cuenta.ts", "src/lib/supabase/server.ts", "src/lib/ventas/cargar-mensajero.ts"];
  assert.deepEqual(fuentes.filter((x) => /createServiceClientGlobal\s*\(/.test(x.t)).map((x) => x.f).sort(), PERMITIDOS);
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
    "src/lib/llamadas/servidor.ts": "cada cuánto se pregunta por país; no guarda datos",
    "src/lib/tienda/escribir-shopify.ts": "ids de pedidos por dominio de la tienda; salen con la clave del Espacio 1",
    "src/lib/tienda/shopify-app.ts": "acceso por dominio; las claves son del Espacio 1 y la salida está cortada para los demás",
    "src/lib/tienda/por-atender-datos.ts": "por chat de una lista que ya se leyó con el espacio",
  };
  const servidor = fuentes.filter((x) => /\.ts$/.test(x.f) && !/^\s*["']use client["']/.test(x.t) && !x.f.startsWith("src/components/"));
  const con = servidor.filter((x) => /^(export )?(const|let) \w+(: [^=\n]+)? = new (Weak)?Map(<[\s\S]{0,200}?>)?\(\);/m.test(x.t));
  assert.ok(con.length >= 10);
  assert.deepEqual(con.filter((x) => !(x.f in REVISADAS) && !/prefijoDelEspacio\(\)/.test(x.t)).map((x) => x.f), []);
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
