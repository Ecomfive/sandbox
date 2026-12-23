// Etapa 0 — tamaño aproximado de cada tabla en la base REAL (solo lectura): cuántas filas calcula Postgres (`Prefer: count=planned`, que usa
// las estadísticas y NO recorre la tabla) y cuánto tarda en contestar. Sirve para decidir el orden y la forma de rellenar `workspace_id`
// (las tablas grandes se hacen por lotes y fuera de horario). No escribe nada ni imprime claves.
// Uso: node scripts/multiespacio/tamano-tablas.mjs <ruta-a-.env.local> [carpeta-salida]
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

const envRuta = process.argv[2];
const salida = process.argv[3] ?? join(process.cwd(), "seguridad/multiespacio");
if (!envRuta) throw new Error("Falta la ruta al .env.local");
const env = Object.fromEntries(
  readFileSync(envRuta, "utf8").split(/\r?\n/).map((l) => l.match(/^([A-Z0-9_]+)=(.*)$/)).filter(Boolean).map((m) => [m[1], m[2].replace(/^["']|["']$/g, "")])
);
const url = env.NEXT_PUBLIC_SUPABASE_URL;
const llave = env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !llave) throw new Error("Faltan NEXT_PUBLIC_SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY en el .env.local");
const cab = { apikey: llave, Authorization: `Bearer ${llave}` };

const raiz = await fetch(`${url}/rest/v1/`, { headers: cab });
if (!raiz.ok) throw new Error(`No pude leer el catálogo de la API (${raiz.status})`);
const api = await raiz.json();
const tablas = Object.keys(api.definitions ?? {}).sort();

const filas = [];
let i = 0;
async function trabajador() {
  while (i < tablas.length) {
    const t = tablas[i++];
    const t0 = performance.now();
    try {
      const r = await fetch(`${url}/rest/v1/${encodeURIComponent(t)}?select=*&limit=0`, { method: "HEAD", headers: { ...cab, Prefer: "count=planned" } });
      const rango = r.headers.get("content-range") ?? "";
      const n = Number(rango.split("/")[1]);
      filas.push({ nombre: t, filas_aprox: Number.isFinite(n) ? n : "", ms: Math.round(performance.now() - t0), estado: r.status });
    } catch (e) {
      filas.push({ nombre: t, filas_aprox: "", ms: Math.round(performance.now() - t0), estado: `error: ${e.message}` });
    }
  }
}
await Promise.all(Array.from({ length: 4 }, trabajador));
filas.sort((a, b) => (Number(b.filas_aprox) || 0) - (Number(a.filas_aprox) || 0));

mkdirSync(salida, { recursive: true });
const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
writeFileSync(join(salida, "tamano-tablas-produccion.csv"), "﻿" + ["nombre,filas_aprox,ms,estado", ...filas.map((f) => [f.nombre, f.filas_aprox, f.ms, f.estado].map(esc).join(","))].join("\n") + "\n");
const total = filas.reduce((s, f) => s + (Number(f.filas_aprox) || 0), 0);
const grandes = filas.filter((f) => Number(f.filas_aprox) >= 100_000);
console.log(`Tablas y vistas leídas: ${filas.length} · filas aprox. en total: ${total.toLocaleString("es")}`);
console.log(`Con 100.000 filas o más: ${grandes.length}`);
console.log("Las 15 más grandes:");
for (const f of filas.slice(0, 15)) console.log(`  ${f.nombre.padEnd(42)} ${String(f.filas_aprox).padStart(12)} filas  ${f.ms} ms`);
console.log(`Con error: ${filas.filter((f) => typeof f.estado === "string" || f.estado >= 400).length}`);
