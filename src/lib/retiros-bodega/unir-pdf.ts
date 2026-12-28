import { PDFDocument } from "pdf-lib";

// Todos los archivos de un retiro en un solo PDF (28 dic 2026, pedido de Hernán: verlos uno tras otro y descargarlos de una vez). Corre en el navegador: los archivos no pasan por el servidor.

export interface ArchivoAUnir {
  nombre: string;
  tipo: "pdf" | "imagen";
  /** El PDF tal cual, o la imagen ya pasada a JPEG. */
  bytes: Uint8Array;
}

/** Hoja carta en puntos, con un margen para que la foto no quede al borde al imprimir. */
const CARTA = { ancho: 612, alto: 792 };
const MARGEN = 24;

/** Une en el orden recibido. Lo que no se puede leer (un PDF dañado o con clave) se anota en `fallidos` y los demás siguen. */
export async function unirEnPdf(archivos: ArchivoAUnir[]): Promise<{ bytes: Uint8Array; paginas: number; fallidos: string[] }> {
  const todo = await PDFDocument.create();
  const fallidos: string[] = [];
  for (const a of archivos) {
    try {
      if (a.tipo === "pdf") {
        const origen = await PDFDocument.load(a.bytes);
        for (const hoja of await todo.copyPages(origen, origen.getPageIndices())) todo.addPage(hoja);
      } else {
        const foto = await todo.embedJpg(a.bytes);
        // Una foto ancha va en hoja acostada; nunca se agranda.
        const acostada = foto.width > foto.height;
        const ancho = acostada ? CARTA.alto : CARTA.ancho;
        const alto = acostada ? CARTA.ancho : CARTA.alto;
        const escala = Math.min((ancho - MARGEN * 2) / foto.width, (alto - MARGEN * 2) / foto.height, 1);
        const w = foto.width * escala;
        const h = foto.height * escala;
        todo.addPage([ancho, alto]).drawImage(foto, { x: (ancho - w) / 2, y: (alto - h) / 2, width: w, height: h });
      }
    } catch {
      fallidos.push(a.nombre);
    }
  }
  const paginas = todo.getPageCount();
  return { bytes: paginas ? await todo.save() : new Uint8Array(), paginas, fallidos };
}
