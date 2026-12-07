// Portal del proveedor y panel del repartidor con la clave temporal (auditoría de seguridad, 7 dic 2026): la guardia de las acciones
// (`cuentaProveedorActual`, `cuentaRepartidorActual`) la rechaza; solo cambiar la clave la acepta; y solo una página que muestra ella misma
// «elige tu clave» abre con la temporal (las demás mandan a esa, sin vueltas). Los módulos son solo de servidor: se revisa su código.
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { test } from "node:test";

const RAIZ = resolve(__dirname, "../../..");
const leer = (ruta: string) => readFileSync(join(RAIZ, ruta), "utf8");

function archivos(dir: string): string[] {
  return readdirSync(join(RAIZ, dir)).flatMap((n) => {
    const ruta = join(dir, n);
    if (statSync(join(RAIZ, ruta)).isDirectory()) return archivos(ruta);
    return /\.(ts|tsx)$/.test(n) && !/\.test\.ts$/.test(n) ? [ruta] : [];
  });
}
const TODOS = archivos("src").map((r) => ({ ruta: relative(RAIZ, join(RAIZ, r)).replace(/\\/g, "/"), texto: leer(r) }));

const PORTALES = [
  {
    sesion: "src/lib/proveedor/sesion.ts",
    actual: "cuentaProveedorActual",
    cambiar: "cuentaProveedorParaCambiarClave",
    temporal: "tieneClaveTemporal",
    requerir: "requireProveedor",
    raiz: "RUTA_PORTAL_PROVEEDOR",
    accion: { archivo: "src/app/proveedor/actions.ts", nombre: "cambiarClaveProveedor" },
  },
  {
    sesion: "src/lib/despacho/sesion-repartidor.ts",
    actual: "cuentaRepartidorActual",
    cambiar: "cuentaRepartidorParaCambiarClave",
    temporal: "repartidorConClaveTemporal",
    requerir: "requireRepartidor",
    raiz: "RUTA_PANEL_REPARTIDOR",
    accion: { archivo: "src/app/repartidor/actions.ts", nombre: "cambiarClaveRepartidor" },
  },
];

const cuerpo = (texto: string, inicio: string) => {
  const desde = texto.indexOf(inicio);
  assert.ok(desde >= 0, inicio);
  const siguiente = texto.indexOf("\nexport ", desde + 1);
  return texto.slice(desde, siguiente < 0 ? undefined : siguiente);
};

for (const p of PORTALES) {
  test(`${p.actual} rechaza la clave temporal y ${p.requerir} manda a «elige tu clave»`, () => {
    const s = leer(p.sesion);
    assert.match(cuerpo(s, `export const ${p.actual}`), new RegExp(`if \\(!cuenta \\|\\| \\(await ${p.temporal}\\(\\)\\)\\) return null;`));
    const req = cuerpo(s, `export async function ${p.requerir}`);
    assert.match(req, new RegExp(`if \\(!opciones\\?\\.conClaveTemporal && \\(await ${p.temporal}\\(\\)\\)\\) redirect\\(${p.raiz}\\);`));
  });

  test(`${p.cambiar} solo lo usa ${p.accion.nombre}`, () => {
    const usos = TODOS.filter((a) => a.ruta !== p.sesion && new RegExp(`\\b${p.cambiar}\\(`).test(a.texto));
    assert.deepEqual(usos.map((a) => a.ruta), [p.accion.archivo]);
    const accion = cuerpo(leer(p.accion.archivo), `export async function ${p.accion.nombre}`);
    assert.match(accion, new RegExp(`const cuenta = await ${p.cambiar}\\(\\);`));
    // Y ninguna otra acción del archivo la usa.
    assert.equal(leer(p.accion.archivo).split(`${p.cambiar}()`).length - 1, 1);
  });

  test(`toda página que abre ${p.requerir} con la clave temporal muestra «elige tu clave» antes de cargar nada`, () => {
    const paginas = TODOS.filter((a) => a.texto.includes(`${p.requerir}({ conClaveTemporal: true })`));
    assert.ok(paginas.length > 0);
    for (const a of paginas) {
      const tras = a.texto.slice(a.texto.indexOf(`${p.requerir}({ conClaveTemporal: true })`));
      const linea = tras.split("\n").findIndex((l) => l.includes(`if (await ${p.temporal}()) return <ElegirClave`));
      assert.ok(linea > 0 && linea <= 3, `${a.ruta}: revisa la clave temporal justo después de ${p.requerir}`);
    }
  });
}
