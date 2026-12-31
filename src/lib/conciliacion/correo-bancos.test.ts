import assert from "node:assert/strict";
import { test } from "node:test";
import { adjuntosDeBanco, consultaBancos, leerCadaMensaje, normalizarRemitente, pareceHoja, remitenteAutorizado } from "./correo-bancos";
import { guardarMensaje } from "./correo-bancos-servidor";

const mensaje = (de: string, verificado: string | null, partes: { filename: string; size?: number }[] = []) => ({
  id: "m1",
  payload: {
    headers: [{ name: "From", value: de }, ...(verificado ? [{ name: "Authentication-Results", value: `mx.google.com; dkim=pass; dmarc=pass (p=REJECT) header.from=${verificado}` }] : [])],
    parts: partes.map((p) => ({ filename: p.filename, body: { attachmentId: "a", size: p.size ?? 100 } })),
  },
});

test("un remitente es un correo o el dominio de una empresa", () => {
  assert.deepEqual([" Alertas@Banco-Ejemplo.com ", "@banco-ejemplo.com"].map(normalizarRemitente), ["alertas@banco-ejemplo.com", "banco-ejemplo.com"]);
  // Un dominio gratuito dejaría pasar a cualquiera; con comillas o llaves se cambiaría la búsqueda.
  for (const x of ["gmail.com", "banco", "a b@c.com", 'x"@c.com', "a@b.com} from:otro.com", "", null]) assert.equal(normalizarRemitente(x), null, String(x));
});

test("sin remitentes no se busca nada", () => {
  assert.equal(consultaBancos([], "2026-12-30"), null);
  assert.equal(consultaBancos(["banco-ejemplo.com"], "2026-12-30"), "{from:banco-ejemplo.com} -in:spam -in:trash -from:me after:2026/12/30");
});

test("solo pasa el remitente autorizado que Google verificó", () => {
  const lista = ["alertas@banco-ejemplo.com", "envios-ejemplo.com"];
  assert.ok(remitenteAutorizado(mensaje("Banco <alertas@banco-ejemplo.com>", "banco-ejemplo.com"), lista));
  assert.ok(remitenteAutorizado(mensaje("info@pagos.envios-ejemplo.com", "pagos.envios-ejemplo.com"), lista));
  for (const m of [
    mensaje("alertas@banco-ejemplo.com", null),
    mensaje("otro@banco-ejemplo.com", "banco-ejemplo.com"),
    mensaje("info@falsoenvios-ejemplo.com", "falsoenvios-ejemplo.com"),
    mensaje("alertas@banco-ejemplo.com <malo@otro-ejemplo.com>", "otro-ejemplo.com"),
  ])
    assert.ok(!remitenteAutorizado(m, lista));
});

test("solo hojas de cálculo, y por su contenido", () => {
  assert.deepEqual(adjuntosDeBanco(mensaje("a@b.com", null, [{ filename: "mov.XLS" }, { filename: "estado.pdf" }, { filename: "x.csv" }, { filename: "g.xlsx", size: 99e6 }])).map((a) => a.nombre), ["mov.XLS", "x.csv"]);
  const t = (s: string) => new TextEncoder().encode(s);
  assert.ok(pareceHoja(t("Fecha;Monto")) && pareceHoja(new Uint8Array([0x50, 0x4b, 3, 4])));
  assert.ok(!pareceHoja(t("%PDF-1.7")) && !pareceHoja(new Uint8Array([1, 0, 2])) && !pareceHoja(new Uint8Array()));
});

test("un mensaje que falla no frena a los demás y se dice", async () => {
  const leidos: string[] = [];
  const guardar = async (id: string) => {
    leidos.push(id);
    if (id === "malo") throw new Error("no se pudo guardar un archivo");
    return 2;
  };
  const r = await leerCadaMensaje(["a", "malo", "b"], 10, guardar, () => 0);
  assert.deepEqual([leidos, r.nuevos], [["a", "malo", "b"], 4]);
  assert.match(r.fallo!, /^Un mensaje no se pudo leer .*no se pudo guardar un archivo$/);
  assert.deepEqual(await leerCadaMensaje(["a"], 10, guardar, () => 0), { nuevos: 2, fallo: null });
  // Sin tiempo no se empieza otro: queda para la próxima.
  assert.deepEqual(await leerCadaMensaje(["a"], 10, guardar, () => 11), { nuevos: 0, fallo: null });
});

test("un mensaje con dos archivos se guarda completo o no se da por leído", async () => {
  const filas: Record<string, unknown>[] = [];
  const subidas: string[] = [];
  let fallaEl = "dos.csv";
  const base = {
    from: () => ({
      upsert: (nuevas: Record<string, unknown>[]) => ({
        select: async () => {
          const entran = nuevas.filter((n) => !filas.some((f) => f.huella === n.huella));
          filas.push(...entran);
          return { data: entran, error: null };
        },
      }),
    }),
    storage: { from: () => ({ upload: async (ruta: string) => (ruta.endsWith(fallaEl) ? { error: { message: "x" } } : (subidas.push(ruta), { error: null })) }) },
  } as unknown as Parameters<typeof guardarMensaje>[0];
  const datos = (s: string) => Buffer.from(s).toString("base64url");
  const m = mensaje("alertas@banco-ejemplo.com", "banco-ejemplo.com");
  const correo = { ...m, internalDate: "1798600000000", payload: { ...m.payload, parts: ["uno.csv", "dos.csv"].map((n) => ({ filename: n, body: { data: datos(`Fecha;${n}`), size: 20 } })) } };
  const red = globalThis.fetch;
  globalThis.fetch = (async () => new Response(JSON.stringify(correo), { status: 200 })) as typeof fetch;
  try {
    const leer = () => guardarMensaje(base, "t", "m1", ["banco-ejemplo.com"]);
    await assert.rejects(leer, /no se pudo guardar un archivo/);
    // Falló el segundo: no quedó nada anotado, así que se vuelve a leer.
    assert.equal(filas.length, 0);
    fallaEl = "ninguno";
    assert.equal(await leer(), 2);
    assert.deepEqual(filas.map((f) => [f.mensaje_id, f.nombre]), [["m1", "uno.csv"], ["m1", "dos.csv"]]);
    // El mismo contenido otra vez: solo se anota que ya había llegado.
    assert.equal(await leer(), 0);
    assert.deepEqual([filas.length, filas[2].estado], [3, "sin_archivo"]);
  } finally {
    globalThis.fetch = red;
  }
});
