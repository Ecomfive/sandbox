import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { filtrarClientes, unidadesDeClientes } from "./clientes-fulfillment";
import { cargarTiendas } from "./datos";

const TIENDAS = [
  { id: "k", nombre: "Kenku", cliente: false },
  { id: "c", nombre: "ClickSi", cliente: true },
  { id: "o", nombre: "Oferfy", cliente: false },
];
const ids = (t: { id: string }[]) => t.map((x) => x.id);

test("un cliente de fulfillment no sale con nuestras tiendas", () => {
  assert.deepEqual(ids(filtrarClientes(TIENDAS, undefined)), ["k", "o"]);
  assert.deepEqual(ids(filtrarClientes(TIENDAS, false)), ["k", "o"]);
  assert.deepEqual(ids(filtrarClientes(TIENDAS, "k")), ["k", "o"], "pedir una tienda nuestra no trae al cliente");
  assert.deepEqual(ids(filtrarClientes(TIENDAS, ["c"])), ["k", "o"], "una dirección con el parámetro repetido no lo trae");
});

test("el cliente solo sale al pedirlo por su id, o donde se trabaja lo físico", () => {
  assert.deepEqual(ids(filtrarClientes(TIENDAS, "c")), ["k", "c", "o"]);
  assert.deepEqual(ids(filtrarClientes(TIENDAS, true)), ["k", "c", "o"]);
});

/** Una base de mentira: `tiendas` y las unidades marcadas como cliente. */
const base = (unidades: { id: string; nombre: string }[] | null) =>
  ({
    from(tabla: string) {
      const filas =
        tabla === "tiendas" ? [{ id: "k", nombre: "Kenku" }, { id: "c", nombre: "ClickSi" }] : (unidades ?? []);
      const error = tabla === "fin_unidades" && unidades === null ? { message: "no existe" } : null;
      const q = { select: () => q, eq: () => q, order: () => q, then: (r: (v: unknown) => unknown) => Promise.resolve({ data: error ? null : filas, error }).then(r) };
      return q;
    },
  }) as never;

test("la lista de tiendas de Gestión de tienda deja fuera a ClickSi (la marca sale de Finanzas)", async () => {
  const clientes = [{ id: "u", nombre: "CLICKSI" }];
  assert.deepEqual(ids((await cargarTiendas(base(clientes), "pa")).tiendas), ["k"]);
  assert.deepEqual(ids((await cargarTiendas(base(clientes), "pa", true)).tiendas), ["k", "c"]);
  assert.equal((await cargarTiendas(base(clientes), "pa", true)).tiendas[1]!.cliente, true);
  assert.deepEqual(ids((await cargarTiendas(base(null), "pa")).tiendas), ["k", "c"], "sin la marca no se esconde nada");
  assert.deepEqual(await unidadesDeClientes(base(null)), []);
});

test("Despacho, Envíos Delivery y la lectura de guías siguen viendo al cliente", () => {
  for (const ruta of ["src/app/(app)/despacho/page.tsx", "src/app/(app)/despacho-ciudad/page.tsx", "src/app/(app)/despacho-ciudad/devoluciones/page.tsx"])
    assert.match(readFileSync(ruta, "utf8"), /tiendasDeLaPersona\([^\n]*?, undefined, true\)/, ruta);
  assert.match(readFileSync("src/lib/tienda/procesar-siscore.ts", "utf8"), /cargarTiendas\(supabase, [^\n]*?, true\)/);
});
