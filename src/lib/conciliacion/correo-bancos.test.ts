import assert from "node:assert/strict";
import { test } from "node:test";
import { adjuntosDeBanco, consultaBancos, normalizarRemitente, pareceHoja, remitenteAutorizado } from "./correo-bancos";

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
