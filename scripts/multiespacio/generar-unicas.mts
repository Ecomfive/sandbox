// Genera la migración 1207 (los códigos únicos pasan a ser únicos POR ESPACIO), su reversa y `src/lib/espacios/unicas-por-espacio.ts` (lo que el servidor usa
// para que `upsert(..., { onConflict })` siga apuntando a una llave que existe). Parte de la base local con 1200–1206 ya aplicadas y SIN la 1207.
// Regla: una llave (PK o UNIQUE) ya es única por espacio si alguna de sus columnas apunta a una tabla propia (por ejemplo `orden_id`); si es un valor «natural»
// (clave, periodo, nombre, id externo de Dropi…) se le antepone `workspace_id`. Los índices únicos sueltos llevan siempre `workspace_id` delante.
// Las llaves foráneas que dependen de una llave cambiada pasan a ser compuestas (workspace_id, …).
// Uso: npx tsx scripts/multiespacio/generar-unicas.mts
/* eslint-disable @typescript-eslint/no-explicit-any */
import { copyFileSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { crearBaseConReintentos } from "./base-local.mjs";

const origen = join(process.cwd(), "supabase/migrations");
const tmp = mkdtempSync(join(tmpdir(), "mig-"));
for (const f of readdirSync(origen)) if (/^\d{4}_.*\.sql$/.test(f) && Number(f.slice(0, 4)) < 1207) copyFileSync(join(origen, f), join(tmp, f));
const { db } = await crearBaseConReintentos(tmp);
rmSync(tmp, { recursive: true, force: true });
const q = async (s: string): Promise<any[]> => (await db.query(s)).rows;

const claves = await q(`
 with ws as (select c.oid from pg_class c join pg_attribute a on a.attrelid=c.oid and a.attname='workspace_id' where c.relnamespace='public'::regnamespace and c.relkind='r')
 select c.relname as tabla, con.conname, con.contype, pg_get_constraintdef(con.oid) as def,
   (select array_agg(a.attname::text order by k.ord) from unnest(con.conkey) with ordinality k(n, ord) join pg_attribute a on a.attrelid=con.conrelid and a.attnum=k.n) as cols,
   exists (select 1 from pg_constraint f where f.contype='f' and f.conrelid=con.conrelid and f.confrelid in (select oid from ws) and f.conkey && con.conkey and f.confrelid <> con.conrelid) as ligada_a_propia,
   -- Un «id» que genera la base (uuid o consecutivo) no se repite entre espacios; uno escrito a mano (texto, o el «1» de una configuración de una sola fila) sí.
   exists (select 1 from pg_attribute a left join pg_attrdef d on d.adrelid=a.attrelid and d.adnum=a.attnum where a.attrelid=con.conrelid and a.attname='id'
     and (a.atttypid='uuid'::regtype or a.attidentity<>'' or pg_get_expr(d.adbin, d.adrelid) like 'nextval%')) as id_generado,
   con.oid as coid, con.conrelid
 from pg_constraint con join pg_class c on c.oid=con.conrelid
 where con.contype in ('u','p') and c.oid in (select oid from ws) order by 1, 2`);
const aCambiar = claves.filter((k) => !k.cols.includes("workspace_id") && !k.ligada_a_propia && !(k.contype === "p" && k.cols.length === 1 && k.cols[0] === "id" && k.id_generado));

const indices = await q(`
 select i.tablename as tabla, i.indexname as nombre, i.indexdef as def from pg_indexes i
 where i.schemaname='public' and i.indexdef ilike 'create unique index%' and i.indexname not in (select conname from pg_constraint where connamespace='public'::regnamespace)
   and i.indexdef not ilike '%(workspace_id%' and i.tablename in (select c.relname from pg_class c join pg_attribute a on a.attrelid=c.oid and a.attname='workspace_id' where c.relnamespace='public'::regnamespace)`);

const conWs = (def: string) => def.replace(/\(/, "(workspace_id, ");
const sinPublic = (s: string) => s.replace(/\bpublic\./g, "");

const subir: string[] = [];
const bajar: string[] = [];
const manual: string[] = [];
const mapa = new Map<string, string[][]>();

for (const k of aCambiar) {
  // Llaves foráneas (de cualquier tabla) que usan EXACTAMENTE esta llave como destino.
  const hijas = await q(`select c.relname as tabla, f.conname, pg_get_constraintdef(f.oid) as def,
      exists (select 1 from pg_attribute a where a.attrelid=f.conrelid and a.attname='workspace_id') as tiene_ws
    from pg_constraint f join pg_class c on c.oid=f.conrelid where f.contype='f' and f.confrelid=${k.conrelid} and f.confkey = (select conkey from pg_constraint where oid=${k.coid})`);
  for (const h of hijas) if (!h.tiene_ws) manual.push(`La tabla «${h.tabla}» depende de ${k.tabla}(${k.cols}) y no tiene workspace_id`);
  const tipo = k.contype === "p" ? "PRIMARY KEY" : "UNIQUE";
  for (const h of hijas) subir.push(`alter table "${h.tabla}" drop constraint "${h.conname}";`);
  subir.push(`alter table "${k.tabla}" drop constraint "${k.conname}";`);
  subir.push(`alter table "${k.tabla}" add constraint "${k.conname}" ${sinPublic(conWs(k.def))};`);
  for (const h of hijas.filter((x) => x.tiene_ws)) {
    // FOREIGN KEY (a, b) REFERENCES t(a, b) [acciones] → FOREIGN KEY (workspace_id, a, b) REFERENCES t(workspace_id, a, b)
    const nuevo = sinPublic(h.def).replace(/FOREIGN KEY \(/, "FOREIGN KEY (workspace_id, ").replace(/REFERENCES (\w+)\(/, "REFERENCES $1(workspace_id, ")
      // Al borrar el padre solo se vacía la columna de siempre, nunca el espacio (que es obligatorio).
      .replace(/ON DELETE SET NULL(?! \()/, `ON DELETE SET NULL (${/FOREIGN KEY \(([^)]*)\)/.exec(h.def)![1]})`);
    subir.push(`alter table "${h.tabla}" add constraint "${h.conname}" ${nuevo};`);
    bajar.unshift(`alter table "${h.tabla}" drop constraint "${h.conname}";`);
    bajar.push(`alter table "${h.tabla}" add constraint "${h.conname}" ${sinPublic(h.def)};`);
  }
  bajar.unshift(`alter table "${k.tabla}" add constraint "${k.conname}" ${sinPublic(k.def)};`);
  bajar.unshift(`alter table "${k.tabla}" drop constraint "${k.conname}";`);
  void tipo;
  const lista = mapa.get(k.tabla) ?? [];
  lista.push(k.cols);
  mapa.set(k.tabla, lista);
}
// Reversa: las hijas se vuelven a crear DESPUÉS de restaurar la llave (ver orden de `bajar`): se reordena abajo.
// Un índice único de columnas sueltas (sin expresión ni filtro) también puede ser el destino de un `onConflict` del servidor.
for (const ix of indices) {
  const simple = /USING \w+ \(([\w", ]+)\)$/i.exec(ix.def)?.[1];
  if (simple) mapa.set(ix.tabla, [...(mapa.get(ix.tabla) ?? []), simple.split(",").map((c: string) => c.trim().replace(/"/g, ""))]);
  subir.push(`drop index if exists "${ix.nombre}";`);
  subir.push(`${sinPublic(ix.def).replace(/^CREATE UNIQUE INDEX (\w+) ON (\w+) USING (\w+) \(/i, 'CREATE UNIQUE INDEX "$1" ON "$2" USING $3 (workspace_id, ')};`);
  bajar.push(`drop index if exists "${ix.nombre}";`);
  bajar.push(`${sinPublic(ix.def)};`);
}

// La reversa debe volver las llaves antes que las foráneas que las usan: se arma aparte y en orden.
const reversa: string[] = [];
const hijasAfuera: string[] = [];
for (const l of bajar) (/FOREIGN KEY/.test(l) && /add constraint/.test(l) ? hijasAfuera : reversa).push(l);
const quitarHijas = reversa.filter((l) => /drop constraint/.test(l) && /_fkey"/.test(l));
const resto = reversa.filter((l) => !quitarHijas.includes(l));

// Funciones SQL con «ON CONFLICT (…)» sobre una llave que cambió: se corrigen en la misma migración, a partir del texto que tenga la base donde se corre.
const llavesDe = new Map<string, string[]>();
for (const k of aCambiar) llavesDe.set(k.tabla, [...(llavesDe.get(k.tabla) ?? []), [...k.cols].sort().join(",")]);
for (const ix of indices) {
  const cols = /USING \w+ \((.*?)\)( NULLS| WHERE|$)/i.exec(ix.def)?.[1];
  if (cols && /^[\w", ]+$/.test(cols)) llavesDe.set(ix.tabla, [...(llavesDe.get(ix.tabla) ?? []), cols.split(",").map((c: string) => c.trim().replace(/"/g, "")).sort().join(",")]);
}
const arreglos: { funcion: string; columnas: string[] }[] = [];
for (const f of await q(`select p.proname as nombre, p.prosrc as texto from pg_proc p where p.pronamespace='public'::regnamespace and p.prosrc ilike '%on conflict%' order by 1`)) {
  const re = /insert\s+into\s+(?:public\.)?"?(\w+)"?|on\s+conflict\s*\(([\w\s,]+)\)/gi;
  let m: RegExpExecArray | null;
  let tabla = "";
  const vistos = new Map<string, boolean>();
  while ((m = re.exec(f.texto))) {
    if (m[1]) { tabla = m[1]; continue; }
    const cols = m[2].split(",").map((c) => c.trim());
    if (cols.includes("workspace_id")) continue;
    const cambia = (llavesDe.get(tabla) ?? []).includes([...cols].sort().join(","));
    const clave = cols.join(",");
    if (vistos.has(clave) && vistos.get(clave) !== cambia) throw new Error(`${f.nombre}: «${clave}» cambia en una tabla y en otra no; hay que hacerla a mano`);
    if (!vistos.has(clave) && cambia) arreglos.push({ funcion: f.nombre, columnas: cols });
    vistos.set(clave, cambia);
  }
}
/** Un DO que cambia «on conflict (a, b)» por «on conflict (workspace_id, a, b)» (o al revés) en cada función, y se detiene si no encuentra el texto. */
const cambiarFunciones = (quitar: boolean) => `do $arreglo$
declare a record; f record; v_antes text; v_despues text;
begin
  for a in select * from (values ${arreglos.map((x) => `('${x.funcion}', '${x.columnas.join(",")}')`).join(", ")}) v(funcion, columnas) loop
    for f in select p.oid from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = a.funcion loop
      v_antes := pg_get_functiondef(f.oid);
      v_despues := regexp_replace(v_antes, 'on\\s+conflict\\s*\\(\\s*${quitar ? "workspace_id\\s*,\\s*" : ""}' || replace(a.columnas, ',', '\\s*,\\s*') || '\\s*\\)', 'on conflict (${quitar ? "" : "workspace_id, "}' || replace(a.columnas, ',', ', ') || ')', 'gi');
      if v_antes = v_despues then raise exception 'La función % no tiene «on conflict (%)»: revisar antes de seguir.', a.funcion, a.columnas; end if;
      execute v_despues;
    end loop;
  end loop;
end $arreglo$;`;

const cabecera = [
  `-- Multiinquilino · paso 3 de 3 (22 dic 2026): los códigos únicos pasan a ser únicos POR ESPACIO (${aCambiar.length} llaves naturales y ${indices.length} índices únicos). GENERADA por scripts/multiespacio/generar-unicas.mts: no se edita a mano.`,
  `-- Después de esto el mismo código (clave, periodo, nombre, SKU, id de Dropi…) puede existir en dos espacios. Requiere 1200–1206. Reversa: supabase/rollbacks/1207_rollback.sql`,
  `-- Las ${new Set(arreglos.map((a) => a.funcion)).size} funciones SQL que hacían «ON CONFLICT (…)» sobre estas llaves se corrigen aquí mismo. El servidor NUEVO entiende las dos formas de llave; el de antes no:`,
  `-- ⚠ SUBE PRIMERO EL SERVIDOR (este mismo cambio, con MULTIESPACIO_ACTIVO apagada) y después corre esta migración; al revés fallarían los guardados.`,
  "",
];
writeFileSync(join(origen, "1207_espacios_unicas.sql"), [...cabecera, ...subir, "", cambiarFunciones(false), "", "notify pgrst, 'reload schema';", "",
  "-- Revisión: debe decir «ok» y 0 llaves sin cambiar.",
  `select case when count(*) = 0 then 'ok' else 'FALTAN' end as estado, count(*) as llaves_sin_cambiar from (values ${aCambiar.map((k) => `('${k.tabla}','${k.conname}')`).join(",")}) v(t, n)`,
  `where not exists (select 1 from pg_constraint c where c.conname = v.n and c.conrelid = ('public.' || v.t)::regclass and pg_get_constraintdef(c.oid) like '%workspace_id%');`, ""].join("\n"));
writeFileSync(join(process.cwd(), "supabase/rollbacks/1207_rollback.sql"), [`-- Reversa de 1207_espacios_unicas.sql: vuelve a las llaves de antes. Si ya hay datos de más de un espacio con el mismo código, falla a propósito (no pierde nada).`,
  cambiarFunciones(true), ...quitarHijas, ...resto, ...hijasAfuera, "notify pgrst, 'reload schema';", ""].join("\n"));

const ts = [
  "// GENERADO por scripts/multiespacio/generar-unicas.mts — no se edita a mano. Las llaves que pasaron a ser únicas por espacio (migración 1207), por tabla.",
  "// El servidor las usa para que `upsert(..., { onConflict: \"clave\" })` apunte a la llave nueva (`workspace_id,clave`).",
  "export const UNICAS_POR_ESPACIO: Readonly<Record<string, readonly (readonly string[])[]>> = {",
  ...[...mapa.entries()].sort().map(([t, ls]) => `  ${t}: ${JSON.stringify(ls)},`),
  "};",
  "",
].join("\n");
writeFileSync(join(process.cwd(), "src/lib/espacios/unicas-por-espacio.ts"), ts);

console.log(`llaves cambiadas: ${aCambiar.length} (PK ${aCambiar.filter((k) => k.contype === "p").length}, UNIQUE ${aCambiar.filter((k) => k.contype === "u").length}) · índices únicos: ${indices.length} · tablas en el mapa: ${mapa.size}`);
console.log(`foráneas a compuestas: ${subir.filter((l) => /FOREIGN KEY/.test(l)).length} · ON CONFLICT corregidos: ${arreglos.length}`);
if (manual.length) console.log("A MANO:\n" + manual.join("\n"));
await db.close();
