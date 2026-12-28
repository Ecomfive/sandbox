// Arma un .tar.gz con los archivos del motor de videos para subirlo una sola vez a la nube de Claude. Formato ustar, sin dependencias, con prueba.
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";

export interface ArchivoMotor {
  /** Con «/», relativa a la carpeta del motor. */
  ruta: string;
  datos: Uint8Array;
}

const BLOQUE = 512;

function cabecera(ruta: string, tamano: number): Buffer {
  const b = Buffer.alloc(BLOQUE);
  let nombre = ruta;
  let prefijo = "";
  if (Buffer.byteLength(nombre) > 100) {
    const corte = [...ruta.matchAll(/\//g)].map((m) => m.index).find((i) => Buffer.byteLength(ruta.slice(i + 1)) <= 100 && Buffer.byteLength(ruta.slice(0, i)) <= 155);
    if (corte === undefined) throw new Error(`Ruta demasiado larga: ${ruta}`);
    prefijo = ruta.slice(0, corte);
    nombre = ruta.slice(corte + 1);
  }
  const octal = (n: number, largo: number) => `${n.toString(8).padStart(largo - 1, "0")}\0`;
  b.write(nombre, 0, 100, "utf8");
  b.write(octal(0o644, 8), 100, "ascii");
  b.write(octal(0, 8), 108, "ascii");
  b.write(octal(0, 8), 116, "ascii");
  b.write(octal(tamano, 12), 124, "ascii");
  b.write(octal(0, 12), 136, "ascii");
  b.write("        ", 148, "ascii");
  b.write("0", 156, "ascii");
  b.write("ustar\u000000", 257, "binary");
  b.write(prefijo, 345, 155, "utf8");
  let suma = 0;
  for (const x of b) suma += x;
  b.write(`${suma.toString(8).padStart(6, "0")}\0 `, 148, "ascii");
  return b;
}

/** Siempre sale igual para los mismos archivos (sin fechas y en orden): la huella dice si el motor cambió. */
export function empaquetar(archivos: ArchivoMotor[], raiz: string): { bytes: Buffer; huella: string } {
  const partes: Buffer[] = [];
  for (const a of [...archivos].sort((x, y) => (x.ruta < y.ruta ? -1 : 1))) {
    if (a.ruta.startsWith("/") || a.ruta.split("/").includes("..")) throw new Error(`Ruta no válida: ${a.ruta}`);
    const datos = Buffer.from(a.datos);
    partes.push(cabecera(`${raiz}/${a.ruta}`, datos.length), datos, Buffer.alloc((BLOQUE - (datos.length % BLOQUE)) % BLOQUE));
  }
  partes.push(Buffer.alloc(BLOQUE * 2));
  const tar = Buffer.concat(partes);
  return { bytes: gzipSync(tar, { level: 9 }), huella: createHash("sha256").update(tar).digest("hex").slice(0, 24) };
}
