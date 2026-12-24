// Genera las migraciones 1201…1206 (columna `workspace_id` + índice en cada tabla con datos propios), sus reversas y la lista que usa el servidor
// (`src/lib/espacios/tablas-propias.ts`). Se corre otra vez cuando alguien crea una tabla nueva: la prueba `tablas-propias.test.ts` falla si la lista no está al día.
// Parte de la base local con TODAS las migraciones MENOS las del multiespacio (1200+), para que el resultado no dependa de lo ya generado.
// Uso: npx tsx scripts/multiespacio/generar-migraciones.mts
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync, copyFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { crearBaseConReintentos } from "./base-local.mjs";
import { GLOBALES, MANUALES_PERSONAS } from "../../src/lib/espacios/clasificacion.js";

const ESPACIO_1 = "00000000-0000-4000-8000-000000000001";
const TROZOS = 6;
const PRIMERA = 1201;
/** Ya se corrieron en la base real (1201 y 1202, 23 dic 2026): no se vuelven a escribir. Una tabla nueva entra en las que faltan. */
const CORRIDAS = 2;

const origen = join(process.cwd(), "supabase/migrations");
const tmp = mkdtempSync(join(tmpdir(), "mig-"));
for (const f of readdirSync(origen)) {
  const n = Number(f.slice(0, 4));
  if (/^\d{4}_.*\.sql$/.test(f) && !(n >= 1200 && /espacios|workspace/.test(f))) copyFileSync(join(origen, f), join(tmp, f));
}
const { db } = await crearBaseConReintentos(tmp);
rmSync(tmp, { recursive: true, force: true });

const filas: { tabla: string }[] = (await db.query(`
  select c.relname as tabla from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r','p')
  and c.relname not in ('workspaces','workspace_miembros','workspace_archivos') order by c.relname`)).rows;
await db.close();

const aparte = new Set<string>([...GLOBALES, ...MANUALES_PERSONAS]);
const propias = filas.map((f) => f.tabla).filter((t) => !aparte.has(t));

const ident = (t: string) => `"${t}"`;
const yaPuestas = new Set(
  Array.from({ length: CORRIDAS }, (_, i) => readFileSync(join(origen, `${PRIMERA + i}_espacios_columnas_${i + 1}.sql`), "utf8")).flatMap((sql) => [...sql.matchAll(/^alter table "([^"]+)" add column/gm)].map((m) => m[1])),
);
const faltan = propias.filter((t) => !yaPuestas.has(t));
const trozo = Math.ceil(faltan.length / (TROZOS - CORRIDAS));
for (let i = CORRIDAS; i < TROZOS; i++) {
  const lote = faltan.slice((i - CORRIDAS) * trozo, (i - CORRIDAS + 1) * trozo);
  if (lote.length === 0) continue;
  const num = PRIMERA + i;
  const nombre = `${num}_espacios_columnas_${i + 1}`;
  const sql = [
    `-- Multiinquilino · paso 2 de 3, parte ${i + 1} de ${TROZOS} (22 dic 2026): \`workspace_id\` (obligatoria, con índice) en ${lote.length} tablas con datos propios. GENERADA por scripts/multiespacio/generar-migraciones.mts: no se edita a mano.`,
    `-- Todo lo que existe hoy queda en el Espacio 1 (valor por defecto). Hasta que el servidor mande el espacio en cada escritura, lo que se guarde sin decirlo también cae ahí.`,
    `-- Requiere 1200. Reversa: supabase/rollbacks/${num}_rollback.sql. Tablas: ${lote[0]} … ${lote[lote.length - 1]}.`,
    "",
    ...lote.flatMap((t) => [
      `alter table ${ident(t)} add column if not exists workspace_id uuid not null default '${ESPACIO_1}' references workspaces(id);`,
      `create index if not exists ${ident(`${t}_ws_idx`.slice(0, 63))} on ${ident(t)} (workspace_id);`,
    ]),
    "",
    "notify pgrst, 'reload schema';",
    "",
    "-- Revisión: debe decir «ok» y 0 tablas sin la columna.",
    `select case when count(*) = 0 then 'ok' else 'FALTAN' end as estado, count(*) as tablas_sin_workspace_id from unnest(array[${lote.map((t) => `'${t}'`).join(",")}]) t(nombre)`,
    `where not exists (select 1 from information_schema.columns c where c.table_schema = 'public' and c.table_name = t.nombre and c.column_name = 'workspace_id');`,
    "",
  ].join("\n");
  const rollback = [
    `-- Reversa de ${nombre}.sql: quita \`workspace_id\` y su índice de esas tablas.`,
    ...lote.flatMap((t) => [`drop index if exists ${ident(`${t}_ws_idx`.slice(0, 63))};`, `alter table ${ident(t)} drop column if exists workspace_id;`]),
    "notify pgrst, 'reload schema';",
    "",
  ].join("\n");
  writeFileSync(join(origen, `${nombre}.sql`), sql);
  mkdirSync(join(process.cwd(), "supabase/rollbacks"), { recursive: true });
  writeFileSync(join(process.cwd(), "supabase/rollbacks", `${num}_rollback.sql`), rollback);
}

/** Las que nacieron con los espacios (1209) ya traen su separación en su propia migración: solo entran en la lista. */
const DE_LOS_ESPACIOS = ["espacio_conexiones", "espacio_tareas"];
const lista = [
  "// GENERADO por scripts/multiespacio/generar-migraciones.mts — no se edita a mano. Las tablas con datos propios de un espacio (llevan `workspace_id`).",
  "// Una tabla nueva que no esté aquí ni en `clasificacion.ts` hace fallar `tablas-propias.test.ts`.",
  `export const TABLAS_PROPIAS: ReadonlySet<string> = new Set([`,
  ...[...propias, ...DE_LOS_ESPACIOS].sort().map((t) => `  "${t}",`),
  "]);",
  "",
].join("\n");
writeFileSync(join(process.cwd(), "src/lib/espacios/tablas-propias.ts"), lista);
console.log(`${propias.length} tablas propias en ${TROZOS} migraciones (${PRIMERA}…${PRIMERA + TROZOS - 1}); aparte: ${aparte.size}`);
