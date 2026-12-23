import assert from "node:assert/strict";
import test from "node:test";
import { rutaEnCarpeta } from "../seguridad/ruta-almacen";
import { carpetaDeCapturas, imagenesDe, leerCapturas, MAX_CAPTURAS, revisarCapturas } from "./capturas-novedad";

const ITEM = "0b1f6a52-3a43-4a6e-9a3c-2f6a8c8d0e11";
const ruta = (n: string, item = ITEM) => `${carpetaDeCapturas(item)}${n}`;

test("lo guardado se lee con forma segura", () => {
  assert.deepEqual(leerCapturas([{ ruta: "a/b.png", nombre: "b.png" }, { ruta: 5 }, null, "x", { ruta: "c.png", nombre: "" }]), [
    { ruta: "a/b.png", nombre: "b.png" },
    { ruta: "c.png", nombre: "captura" },
  ]);
  assert.deepEqual(leerCapturas(null), []);
  assert.deepEqual(leerCapturas({ ruta: "x" }), []);
  assert.equal(leerCapturas(Array.from({ length: 20 }, (_, i) => ({ ruta: `r${i}`, nombre: "n" }))).length, MAX_CAPTURAS);
});

test("al guardar solo valen capturas de la carpeta de ese producto, sin repetir y pocas", () => {
  assert.deepEqual(revisarCapturas(ITEM, undefined, rutaEnCarpeta), { capturas: [] });
  assert.deepEqual(revisarCapturas(ITEM, [{ ruta: ruta("1-a.png"), nombre: "a.png" }, { ruta: ruta("1-a.png"), nombre: "a.png" }], rutaEnCarpeta), { capturas: [{ ruta: ruta("1-a.png"), nombre: "a.png" }] });
  // De otro producto, con «..» o fuera de la carpeta: se rechazan.
  assert.ok("error" in revisarCapturas(ITEM, [{ ruta: ruta("1-a.png", "otro-producto"), nombre: "a" }], rutaEnCarpeta));
  assert.ok("error" in revisarCapturas(ITEM, [{ ruta: `${carpetaDeCapturas(ITEM)}../retiros/x.pdf`, nombre: "a" }], rutaEnCarpeta));
  assert.ok("error" in revisarCapturas(ITEM, [{ ruta: "retiros/x.pdf", nombre: "a" }], rutaEnCarpeta));
  assert.ok("error" in revisarCapturas(ITEM, "no es una lista", rutaEnCarpeta));
  assert.ok("error" in revisarCapturas(ITEM, Array.from({ length: MAX_CAPTURAS + 1 }, (_, i) => ({ ruta: ruta(`${i}.png`), nombre: "n" })), rutaEnCarpeta));
});

test("de lo que se pega solo se toman las imágenes y a un pantallazo se le pone nombre", () => {
  const png = new File(["x"], "image.png", { type: "image/png" });
  const foto = new File(["x"], "factura.jpg", { type: "image/jpeg" });
  const pdf = new File(["x"], "orden.pdf", { type: "application/pdf" });
  const r = imagenesDe([png, pdf, foto]);
  assert.deepEqual(r.map((f) => f.name), ["captura-1.png", "factura.jpg"]);
  assert.equal(imagenesDe([pdf]).length, 0);
});
