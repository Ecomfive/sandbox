// Arma public/extensiones/ecomfive-dropi.zip con la carpeta extension/ecomfive-dropi/ (1 dic 2026, pedido de Hernán: que las asesoras la descarguen
// desde el sistema sin pedirle nada a nadie). Sin librerías: zip con deflate, fecha fija (el mismo contenido da el mismo archivo).
// Hay que volver a correrlo cada vez que cambie algo de la extensión: la prueba src/lib/dropi-actualizar/descarga-extension.test.ts lo exige.
//   node scripts/generar-zip-extension.mjs [carpeta] [--sin-carpeta]
import { readdirSync, readFileSync, statSync, writeFileSync, mkdirSync } from "node:fs";
import { join, relative, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateRawSync } from "node:zlib";

const raiz = join(dirname(fileURLToPath(import.meta.url)), "..");
// Sin argumento arma la de Dropi; con el nombre de otra carpeta de extension/ (por ejemplo ecomfive-lilibot) arma la suya.
const carpeta = process.argv[2] ?? "ecomfive-dropi";
// Los archivos van siempre dentro de una carpeta con el nombre de la extensión: «Extraer aquí» (7-Zip, WinRAR) no los deja sueltos en Descargas (28 dic 2026, Lilibot). El de Dropi
// salía suelto: una asesora extrajo en Descargas, solo vio la subcarpeta «lectores», la eligió y Chrome dijo «Falta el archivo de manifiesto» (2 ene 2027). `--sin-carpeta` ya no se usa.
const conCarpeta = !process.argv.includes("--sin-carpeta");
const origen = join(raiz, "extension", carpeta);
const destino = join(raiz, "public", "extensiones", `${carpeta}.zip`);

const TABLA = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (b) => {
  let c = 0xffffffff;
  for (const x of b) c = TABLA[(c ^ x) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

function archivos(dir) {
  return readdirSync(dir)
    .sort()
    .flatMap((n) => {
      const p = join(dir, n);
      return statSync(p).isDirectory() ? archivos(p) : [p];
    });
}

// 1980-01-01 00:00 (formato MS-DOS): fecha fija para que el zip no cambie si el contenido no cambió.
const HORA = 0;
const FECHA = (0 << 9) | (1 << 5) | 1;
const u16 = (n) => Buffer.from([n & 255, (n >> 8) & 255]);
const u32 = (n) => Buffer.from([n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255]);

const locales = [];
const centrales = [];
let pos = 0;
for (const ruta of archivos(origen)) {
  const nombre = Buffer.from((conCarpeta ? `${carpeta}/` : "") + relative(origen, ruta).split("\\").join("/"), "utf8");
  // Los textos van con fin de línea LF: en Windows git los deja con CRLF y en GitHub con LF, y el zip tiene que salir igual en los dos
  // (2 dic 2026: armado en Windows, la prueba fallaba en GitHub). Chrome carga la extensión igual con cualquiera de los dos.
  const crudo = readFileSync(ruta);
  const datos = /\.(js|json|html|css|txt|md)$/i.test(ruta) ? Buffer.from(crudo.toString("utf8").replace(/\r\n/g, "\n"), "utf8") : crudo;
  const comprimido = deflateRawSync(datos, { level: 9 });
  const crc = crc32(datos);
  const cab = Buffer.concat([u32(0x04034b50), u16(20), u16(0x0800), u16(8), u16(HORA), u16(FECHA), u32(crc), u32(comprimido.length), u32(datos.length), u16(nombre.length), u16(0), nombre]);
  locales.push(cab, comprimido);
  centrales.push(Buffer.concat([u32(0x02014b50), u16(20), u16(20), u16(0x0800), u16(8), u16(HORA), u16(FECHA), u32(crc), u32(comprimido.length), u32(datos.length), u16(nombre.length), u16(0), u16(0), u16(0), u16(0), u32(0), u32(pos), nombre]));
  pos += cab.length + comprimido.length;
}
const dir = Buffer.concat(centrales);
const fin = Buffer.concat([u32(0x06054b50), u16(0), u16(0), u16(centrales.length), u16(centrales.length), u32(dir.length), u32(pos), u16(0)]);
mkdirSync(dirname(destino), { recursive: true });
writeFileSync(destino, Buffer.concat([...locales, dir, fin]));
console.log(`${destino}: ${centrales.length} archivos`);
