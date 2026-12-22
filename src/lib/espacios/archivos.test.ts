import { test } from "node:test";
import assert from "node:assert/strict";
import { bucketDelEspacio, type RegistroArchivos } from "./archivos";
import { ESPACIO_1_ID as E1 } from "./constantes";

const E2 = "00000000-0000-4000-8000-0000000000e2";
const E3 = "00000000-0000-4000-8000-0000000000e3";

/** Un Storage de mentira con sus archivos, y el registro en memoria. */
function montar() {
  const archivos = new Set(["compras/uno.pdf", "compras/dos.pdf", "suelto.pdf"]); // de antes de los espacios: del Espacio 1
  const anotados = new Map<string, string>();
  const registro: RegistroArchivos = {
    duenos: async (_b, r) => new Map(r.filter((x) => anotados.has(x)).map((x) => [x, anotados.get(x)!])),
    enCarpeta: async (_b, c) => new Map([...anotados].filter(([r]) => !c || r.startsWith(`${c}/`))),
    anotar: async (_b, r, e) => { for (const x of r) if (!anotados.has(x)) anotados.set(x, e); return r.every((x) => anotados.get(x) === e); },
    olvidar: async (_b, r, e) => { for (const x of r) if (anotados.get(x) === e) anotados.delete(x); },
  };
  const ok = (data: unknown) => ({ data, error: null });
  const real = {
    upload: async (r: string) => (archivos.add(r), ok({ path: r })),
    createSignedUploadUrl: async (r: string) => ok({ path: r, token: "t" }),
    download: async (r: string) => (archivos.has(r) ? ok(`contenido de ${r}`) : { data: null, error: { message: "Object not found" } }),
    exists: async (r: string) => ok(archivos.has(r)),
    createSignedUrl: async (r: string) => ok({ signedUrl: `firmada:${r}` }),
    createSignedUrls: async (l: string[]) => ok(l.map((r) => ({ path: r, signedUrl: `firmada:${r}`, error: null }))),
    remove: async (l: string[]) => (l.forEach((r) => archivos.delete(r)), ok(l)),
    move: async (a: string, b: string) => (archivos.delete(a), archivos.add(b), ok({})),
    copy: async (_a: string, b: string) => (archivos.add(b), ok({})),
    list: async (c = "") => ok([...new Set([...archivos].filter((r) => !c || r.startsWith(`${c}/`)).map((r) => (c ? r.slice(c.length + 1) : r)).map((r) => r.split("/")[0] + (r.includes("/") ? "/" : "")))].map((n) => ({ name: n.replace("/", ""), id: n.endsWith("/") ? null : n }))),
    getPublicUrl: (r: string) => ({ data: { publicUrl: `publica:${r}` } }),
  };
  return { archivos, en: (e: string | null) => bucketDelEspacio(real, "wms-compras", async () => e, registro), avatares: bucketDelEspacio(real, "avatars", async () => null, registro) };
}

test("un espacio nuevo no abre, no firma, no copia ni borra los archivos del Espacio 1", async () => {
  const { en, archivos } = montar();
  const b = en(E2);
  assert.ok((await b.download("compras/uno.pdf")).error);
  assert.ok((await b.createSignedUrl("compras/uno.pdf", 60)).error);
  assert.ok((await b.remove(["compras/uno.pdf"])).error);
  assert.ok((await b.copy("compras/uno.pdf", "mio/copia.pdf")).error);
  assert.ok((await b.move("compras/uno.pdf", "mio/uno.pdf")).error);
  assert.equal((await b.exists("compras/uno.pdf")).data, false);
  assert.deepEqual([...archivos].sort(), ["compras/dos.pdf", "compras/uno.pdf", "suelto.pdf"]);
});
test("no puede pisar un archivo del Espacio 1 subiendo a la misma ruta, ni quedarse con ella después", async () => {
  const { en } = montar();
  assert.ok((await en(E2).upload("compras/uno.pdf", "x", { upsert: true })).error);
  assert.ok((await en(E2).createSignedUploadUrl("compras/uno.pdf", { upsert: true })).error);
  assert.ok((await en(E2).download("compras/uno.pdf")).error);
  assert.equal((await en(E1).download("compras/uno.pdf")).error, null);
});
test("lo que sube un espacio lo abre él, y no el Espacio 1 ni un tercero", async () => {
  const { en } = montar();
  assert.equal((await en(E2).upload("compras/tres.pdf", "x")).error, null);
  assert.equal((await en(E2).download("compras/tres.pdf")).error, null);
  for (const otro of [E1, E3]) {
    assert.ok((await en(otro).download("compras/tres.pdf")).error);
    assert.ok((await en(otro).upload("compras/tres.pdf", "x")).error);
    assert.ok((await en(otro).remove(["compras/tres.pdf"])).error);
  }
});
test("pedir varias firmas mezcladas: las ajenas vienen como si no existieran, en el mismo orden", async () => {
  const { en } = montar();
  await en(E2).upload("mio.pdf", "x");
  const { data } = await en(E2).createSignedUrls(["compras/uno.pdf", "mio.pdf", "no-existe.pdf"], 60);
  assert.deepEqual(data.map((d: { path: string; signedUrl: string | null }) => [d.path, d.signedUrl]), [["compras/uno.pdf", null], ["mio.pdf", "firmada:mio.pdf"], ["no-existe.pdf", null]]);
});
test("listar una carpeta muestra solo lo propio, y no el nombre de las carpetas ajenas", async () => {
  const { en } = montar();
  await en(E2).upload("compras/tres.pdf", "x");
  await en(E2).upload("secreta/a.pdf", "x");
  const nombres = async (e: string, c = "") => (await en(e).list(c)).data.map((f: { name: string }) => f.name).sort();
  assert.deepEqual(await nombres(E2, "compras"), ["tres.pdf"]);
  assert.deepEqual(await nombres(E1, "compras"), ["dos.pdf", "uno.pdf"]);
  assert.deepEqual(await nombres(E1), ["compras", "suelto.pdf"]);
  assert.deepEqual(await nombres(E3), []);
});
test("la misma ruta escrita de otra forma no sirve de atajo", async () => {
  const { en } = montar();
  for (const r of ["compras//uno.pdf", "/compras/uno.pdf", "x/../compras/uno.pdf", "compras/./uno.pdf", ""]) assert.ok((await en(E2).download(r)).error, r);
});
test("sin espacio no se abre nada; los avatares son de la persona y no de un espacio", async () => {
  const { en, avatares } = montar();
  await assert.rejects(en(null).download("compras/uno.pdf"), /sin espacio/);
  assert.equal(avatares.getPublicUrl("p/avatar.png").data.publicUrl, "publica:p/avatar.png");
});
