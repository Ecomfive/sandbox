import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";

// El logo de Ecomfive escrito a mano saldría también en los otros espacios.
test("el logo de Ecomfive solo lo ponen las pantallas que preguntan el espacio o las de antes de entrar", () => {
  const permitidos = [
    "src/components/logo-espacio.tsx",
    "src/app/imprimir/remision/[id]/papel-remision.tsx",
    // Sin sesión todavía: la marca del programa.
    "src/app/login/page.tsx",
    "src/app/dos-pasos/page.tsx",
    "src/app/elegir-contrasena/page.tsx",
    "src/app/privacidad/page.tsx",
  ];
  const archivos = execFileSync("git", ["grep", "-l", "--untracked", "/brand/ecomfive-", "--", "src/**/*.tsx"], { encoding: "utf8" }).trim().split(/\r?\n/);
  assert.deepEqual(archivos.filter((a) => !permitidos.includes(a)), []);
});

test("el ícono de la pestaña de cada espacio existe y ningún archivo de `src/app` le gana", () => {
  for (const i of ["icono-ecomfive", "icono-ecomfive-apple", "icono-x", "icono-x-apple"]) assert.ok(existsSync(`public/brand/${i}.png`), i);
  for (const f of ["src/app/icon.png", "src/app/apple-icon.png", "src/app/favicon.ico"]) assert.ok(!existsSync(f), f);
});
