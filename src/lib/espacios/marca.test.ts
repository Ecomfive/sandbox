import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { marcaDe } from "./marca";
import { ESPACIO_1_ID } from "./constantes";

test("Ecomfive conserva su color; otro espacio va en azul verdoso; apagado o sin sesión, el de siempre", () => {
  const antes = process.env.MULTIESPACIO_ACTIVO;
  const otro = "11111111-1111-4111-8111-111111111111";
  process.env.MULTIESPACIO_ACTIVO = "1";
  assert.deepEqual([marcaDe(ESPACIO_1_ID), marcaDe(null), marcaDe(otro)], [undefined, undefined, "verdoso"]);
  process.env.MULTIESPACIO_ACTIVO = "";
  assert.equal(marcaDe(otro), undefined);
  if (antes === undefined) delete process.env.MULTIESPACIO_ACTIVO;
  else process.env.MULTIESPACIO_ACTIVO = antes;
});

// Una variable de marca nueva sin su azul verdoso dejaría un morado suelto en el otro espacio.
test("cada variable de marca tiene su valor en azul verdoso", () => {
  const css = readFileSync("src/app/globals.css", "utf8").replace(/\r/g, "");
  const bloque = (selector: string) => {
    const desde = css.indexOf(`\n${selector} {`);
    assert.ok(desde >= 0, selector);
    return css.slice(desde, css.indexOf("\n}", desde));
  };
  const variables = (texto: string) => [...texto.matchAll(/^\s*(--[\w-]+):/gm)].map((m) => m[1]);
  const verdoso = variables(bloque(':root[data-marca="verdoso"]'));
  for (const v of variables(bloque(":root")).filter((n) => n.startsWith("--marca-"))) assert.ok(verdoso.includes(v), v);
  for (const v of ["--primario", "--primario-suave", "--accent", "--accent-hover", "--accent-foreground", "--neon", "--neon-brillo", "--privado", "--nivel-edicion", "--grafica-2"]) assert.ok(verdoso.includes(v), v);
});
