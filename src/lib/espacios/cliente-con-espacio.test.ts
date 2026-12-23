/* eslint-disable @typescript-eslint/no-explicit-any */
import { test } from "node:test";
import assert from "node:assert/strict";
import { conEspacio } from "./cliente-con-espacio";

const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

/** Un «Supabase» falso: cada constructor anota las llamadas y, al esperarlo, devuelve esa lista. */
function falso() {
  const consultas: { tabla: string; llamadas: [string, unknown[]][] }[] = [];
  const cliente = {
    rpcLlamadas: [] as string[],
    rpc(nombre: string) {
      this.rpcLlamadas.push(nombre);
      return Promise.resolve({ data: null, error: null });
    },
    from(tabla: string) {
      const q = { tabla, llamadas: [] as [string, unknown[]][] };
      consultas.push(q);
      const b: any = new Proxy({}, {
        get(_t, p) {
          if (p === "then") return (ok: any) => Promise.resolve({ data: q.llamadas, error: null }).then(ok);
          return (...a: unknown[]) => (q.llamadas.push([String(p), a]), b);
        },
      });
      return b;
    },
  };
  return { cliente, consultas };
}
const opciones = (espacio: string | null, extra = {}) => ({ esPropia: (t: string) => t.startsWith("ven_"), resolver: async () => espacio, ...extra });

test("select: añade el filtro del espacio justo después de la operación y respeta el resto", async () => {
  const { cliente, consultas } = falso();
  const db = conEspacio(cliente, opciones(A));
  await db.from("ven_ordenes").select("id, total").eq("estado", "nuevo").order("fecha").limit(5);
  assert.deepEqual(consultas[0].llamadas, [["select", ["id, total"]], ["eq", ["workspace_id", A]], ["eq", ["estado", "nuevo"]], ["order", ["fecha"]], ["limit", [5]]]);
});

test("update y delete solo tocan el espacio de la petición", async () => {
  const { cliente, consultas } = falso();
  const db = conEspacio(cliente, opciones(A));
  await db.from("ven_ordenes").update({ estado: "x" }).eq("id", 1);
  await db.from("ven_ordenes").delete().eq("id", 2);
  assert.deepEqual(consultas[0].llamadas.slice(0, 2), [["update", [{ estado: "x" }]], ["eq", ["workspace_id", A]]]);
  assert.deepEqual(consultas[1].llamadas.slice(0, 2), [["delete", []], ["eq", ["workspace_id", A]]]);
});

test("insert y upsert ponen el espacio en cada fila, aunque la fila diga otro", async () => {
  const { cliente, consultas } = falso();
  const db = conEspacio(cliente, opciones(A));
  await db.from("ven_ordenes").insert([{ id: 1 }, { id: 2, workspace_id: B }]);
  await db.from("ven_ordenes").upsert({ id: 3 }, { onConflict: "id" }).select();
  assert.deepEqual(consultas[0].llamadas[0], ["insert", [[{ id: 1, workspace_id: A }, { id: 2, workspace_id: A }]]]);
  assert.deepEqual(consultas[1].llamadas[0], ["upsert", [{ id: 3, workspace_id: A }, { onConflict: "id" }]]);
  assert.deepEqual(consultas[1].llamadas[1], ["select", []]);
});

test("una tabla que no es propia, rpc y lo demás pasan sin cambios", async () => {
  const { cliente, consultas } = falso();
  const db = conEspacio(cliente, opciones(A));
  await db.from("paises").select("*");
  await db.rpc("alguna_funcion");
  assert.deepEqual(consultas[0].llamadas, [["select", ["*"]]]);
  assert.deepEqual(cliente.rpcLlamadas, ["alguna_funcion"]);
});

test("cada petición usa SU espacio, aunque el mismo cliente se reuse", async () => {
  const { cliente, consultas } = falso();
  let actual: string | null = A;
  const db = conEspacio(cliente, { esPropia: () => true, resolver: async () => actual });
  await db.from("ven_x").select("*");
  actual = B;
  await db.from("ven_x").select("*");
  assert.equal(consultas[0].llamadas[1][1][1], A);
  assert.equal(consultas[1].llamadas[1][1][1], B);
});

test("sin espacio: no estricto consulta como antes y avisa; estricto rechaza", async () => {
  const { cliente } = falso();
  const avisos: string[] = [];
  await conEspacio(cliente, opciones(null, { alSinEspacio: (t: string) => avisos.push(t) })).from("ven_ordenes").select("*");
  assert.deepEqual(avisos, ["ven_ordenes"]);
  await assert.rejects(async () => conEspacio(cliente, opciones(null, { estricto: true })).from("ven_ordenes").select("*"), /sin espacio/);
});

test("el constructor se puede esperar con then/catch/finally y con Promise.resolve", async () => {
  const { cliente } = falso();
  const db = conEspacio(cliente, opciones(A));
  const r1 = await Promise.resolve(db.from("ven_ordenes").select("*"));
  assert.equal((r1 as any).error, null);
  let fin = false;
  await db.from("ven_ordenes").select("*").finally(() => (fin = true));
  assert.equal(fin, true);
});

test("upsert: el onConflict de una llave que pasó a ser por espacio lleva workspace_id", async () => {
  const { cliente, consultas } = falso();
  const db = conEspacio(cliente, opciones(A, { ajustarOnConflict: (_t: string, c: string[]) => ["workspace_id", ...c] }));
  await db.from("ven_config").upsert({ clave: "x" }, { onConflict: "clave", ignoreDuplicates: true });
  await db.from("ven_config").upsert({ clave: "y" });
  assert.deepEqual(consultas[0].llamadas[0], ["upsert", [{ clave: "x", workspace_id: A }, { onConflict: "workspace_id,clave", ignoreDuplicates: true }]]);
  assert.deepEqual(consultas[1].llamadas[0], ["upsert", [{ clave: "y", workspace_id: A }]]);
});
