// Las consultas de bodegas (Ventas por tienda › Ajustes por tienda) y de casos (CRM) contra una base de prueba con todas las migraciones: pedían una columna y unas relaciones que
// no existen, y como el error no se miraba salían vacías. Lo que necesita la base se salta si PGlite no está instalado (ver scripts/preview/README.md).
/* eslint-disable @typescript-eslint/no-explicit-any */
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { obtenerDatosCrm } from "@/app/(app)/crm-dropshippers/datos-crm";
import { bodegaDeTienda } from "@/lib/tienda/cambios-producto-datos";
import { cargarOperacion } from "./cargar-operacion";
import { nombrarBodegas } from "./operacion";

const raiz = process.cwd();
const modulo = (ruta: string) => import(pathToFileURL(join(raiz, ruta)).href);
let db: any = null;
let servidor: any = null;
let supabase: SupabaseClient;
let salto: string | undefined;

before(async () => {
  const { cargarPGlite } = await modulo("scripts/preview/pglite.mts");
  try {
    await cargarPGlite();
  } catch {
    salto = "PGlite no está instalado";
    return;
  }
  const { crearBase } = await modulo("scripts/preview/base.mts");
  const { crearServidor } = await modulo("scripts/preview/postgrest.mts");
  const base = await crearBase(undefined, join(raiz, "supabase/migrations"), () => {});
  db = base.db;
  // Unas pocas migraciones usan tablas de otras con número mayor: se reintentan al final.
  for (const f of base.fallas as string[]) await db.exec(readFileSync(join(raiz, "supabase/migrations", f.split(": ")[0]), "utf8").replace(/^\uFEFF/, "")).catch(() => db.exec("rollback").catch(() => {}));
  const clave = "x".repeat(64);
  servidor = (await crearServidor(db, { clave })).servidor;
  await new Promise<void>((listo) => servidor.listen(0, "127.0.0.1", () => listo()));
  supabase = createClient(`http://127.0.0.1:${servidor.address().port}`, clave, { auth: { persistSession: false } });
}, { timeout: 240_000 });
after(async () => {
  servidor?.closeAllConnections?.();
  servidor?.close();
  await db?.close();
});

const uno = async (sql: string, p: unknown[] = []) => (await db.query(sql, p)).rows[0];

test("un nombre de bodega repetido lleva su país; el que no se repite queda igual", () => {
  const r = nombrarBodegas([
    { id: "1", nombre: "Despacho", paises: { codigo: "PA" } },
    { id: "2", nombre: "Despacho", paises: [{ codigo: "CR" }] },
    { id: "3", nombre: "Central", paises: { codigo: "PA" } },
  ]);
  assert.deepEqual(r.map((b) => b.nombre), ["Despacho (PA)", "Despacho (CR)", "Central"]);
});

test("Ajustes por tienda recibe las bodegas activas, y la elegida es la que usan los cambios de producto", async (t) => {
  if (salto) return t.skip(salto);
  const pais = (await uno(`select id from paises where codigo = 'PA'`)).id;
  const activa = (await uno(`insert into wms_bodegas (pais_id, nombre, codigo) values ($1, 'Bodega de prueba', 'prueba-a') returning id`, [pais])).id;
  const inactiva = (await uno(`insert into wms_bodegas (pais_id, nombre, codigo, activa) values ($1, 'Bodega apagada', 'prueba-b', false) returning id`, [pais])).id;
  const op = await cargarOperacion(supabase, [], [], [], [], "2026-12-22");
  assert.ok(!("error" in op), "la operación se carga");
  assert.ok(op.bodegas.some((b) => b.id === activa && b.nombre === "Bodega de prueba"));
  assert.ok(!op.bodegas.some((b) => b.id === inactiva));

  const unidad = (await uno(`select id from fin_unidades limit 1`)).id;
  await db.query(`insert into ven_tiendas_conexion (unidad_id, dominio, token_cifrado, bodega_id) values ($1, 'prueba.myshopify.com', 'x', $2)`, [unidad, activa]);
  assert.deepEqual(await bodegaDeTienda(supabase, unidad), { id: activa, nombre: "Bodega de prueba" });
});

test("el CRM muestra los casos con el nombre del dropshipper, y al escalar se encuentra a su líder", async (t) => {
  if (salto) return t.skip(salto);
  const pais = (await uno(`select id from paises where codigo = 'PA'`)).id;
  const ds = (await uno(`insert into dropshippers (nombre, pais_id) values ('Dropshipper de prueba', $1) returning id`, [pais])).id;
  await db.query(`insert into dropshipper_paises (dropshipper_id, pais_id) values ($1, $2) on conflict do nothing`, [ds, pais]);
  await db.query(`insert into casos_dropshipper (dropshipper_id, pais_id, titulo, tipo) values ($1, $2, 'No llegó el pedido', 'pedido')`, [ds, pais]);
  const datos = await obtenerDatosCrm(supabase, pais);
  assert.deepEqual(datos.casos.map((c) => [c.titulo, c.dropshipper]), [["No llegó el pedido", "Dropshipper de prueba"]]);
  assert.equal(datos.resumen.casosAbiertos, 1);

  // La misma consulta que usa `escalarCaso`, leída del código para que no se separen.
  const codigo = readFileSync(join(raiz, "src/app/(app)/crm-dropshippers/actions.ts"), "utf8");
  const campos = codigo.match(/"(id, numero, titulo, dropshipper_id, escalado_en, [^"]+)"/)?.[1];
  assert.ok(campos, "no se encontró la consulta de escalarCaso");
  const { error } = await supabase.from("casos_dropshipper").select(campos).limit(1);
  assert.equal(error, null);
});
