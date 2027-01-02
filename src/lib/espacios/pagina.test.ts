import { test } from "node:test";
import assert from "node:assert/strict";
import { CABECERA_PAGINA, OTRO_ESPACIO, conEspacioDePagina, paginaDeOtroEspacio, rechazoPorPestana } from "./pagina";

const A = "00000000-0000-4000-8000-000000000001", B = "00000000-0000-4000-8000-0000000000e2";
const SITIO = "https://sistema.test/compras";

test("una pestaña de otro espacio se rechaza; la del espacio elegido y la que no dice ninguno, pasan", async () => {
  const r = rechazoPorPestana(new Headers({ [CABECERA_PAGINA]: A }), B);
  assert.equal(r?.status, 409);
  assert.equal(r?.headers.get("content-type"), "text/plain"); // exacto: así Next muestra el mensaje
  assert.equal(await r?.text(), OTRO_ESPACIO);
  assert.equal(rechazoPorPestana(new Headers({ [CABECERA_PAGINA]: B.toUpperCase() }), B), null);
  assert.equal(rechazoPorPestana(new Headers(), B), null);
  // Sin cookie, o con una escrita a mano, decide `actual.ts` con el espacio real de la persona.
  assert.equal(rechazoPorPestana(new Headers({ [CABECERA_PAGINA]: A }), undefined), null);
  assert.equal(rechazoPorPestana(new Headers({ [CABECERA_PAGINA]: A }), "cualquier-cosa"), null);
  assert.ok(paginaDeOtroEspacio(A, B) && !paginaDeOtroEspacio(null, B) && !paginaDeOtroEspacio(A, null));
});

test("la cabecera va solo a nuestro servidor, sin perder las demás ni salir hacia otra plataforma", () => {
  const poner = (u: RequestInfo | URL, i?: RequestInit, e: string | null = A) => new Headers(conEspacioDePagina(u, i, e, SITIO)[1]?.headers);
  assert.equal(poner("/api/lecturas", { method: "POST", headers: { "Next-Action": "x" } }).get(CABECERA_PAGINA), A);
  assert.equal(poner("/api/lecturas", { headers: { "Next-Action": "x" } }).get("next-action"), "x");
  assert.equal(poner(new URL("https://sistema.test/x?_rsc=1")).get(CABECERA_PAGINA), A);
  assert.equal(poner(new Request("https://sistema.test/x", { headers: { rsc: "1" } })).get("rsc"), "1");
  assert.equal(poner("https://archivos.test/subir", { method: "PUT" }).get(CABECERA_PAGINA), null);
  assert.equal(poner("/api/lecturas", {}, null).get(CABECERA_PAGINA), null);
});
