import type { SupabaseClient } from "@supabase/supabase-js";
import type { ContextoConsumo } from "@/lib/ia/consumo";
import { generarImagen } from "@/lib/landings/gemini-api";
import { detectarImagen } from "@/lib/seguridad/imagen";
import { descargarPublico } from "@/lib/seguridad/url-externa";
import { promptFoto, type FotoPlan } from "./asistente";
import { cargarEstilos } from "./estilos-datos";
import { pedirIA, proveedorTexto } from "./proveedor";
import { avisoDeReintento, compararTexto, lineaRiesgosa, normalizarTextos, pedidoLeerTexto, textoLeido } from "./texto-imagen";

type Consumo = (operacion: "foto" | "foto_texto") => ContextoConsumo;
export interface FotoGenerada {
  bytes: Uint8Array;
  tipo: string;
  extension: string;
  textos: string[];
  /** Si el texto de la imagen salió bien escrito; null si no lleva o no se pudo comprobar. */
  textoOk: boolean | null;
}

const MAX_REFERENCIA = 10 * 1024 * 1024;
const aBytes = (base64: string) => new Uint8Array(Buffer.from(base64, "base64"));

/** La foto del producto, para mandársela a Gemini y que salga igual; null si no se pudo leer. */
async function referenciaDe(url: string): Promise<{ mime: string; base64: string } | null> {
  const d = await descargarPublico(url, MAX_REFERENCIA);
  if (!("bytes" in d)) return null;
  const tipo = detectarImagen(d.bytes.slice(0, 64));
  return tipo && tipo.tipo !== "image/gif" ? { mime: tipo.tipo, base64: Buffer.from(d.bytes).toString("base64") } : null;
}

/** Lee la imagen con la IA de texto y comprueba que trae las líneas pedidas bien escritas. null si no se pudo comprobar (sin IA de texto o con error). */
async function textoBienEscrito(imagen: string, esperados: string[], consumo: ContextoConsumo): Promise<{ ok: boolean; faltantes: string[] } | null> {
  if (!(await proveedorTexto())) return null;
  const r = await pedirIA({ ...pedidoLeerTexto(), imagenes: [imagen] }, false, consumo);
  if ("error" in r) return null;
  return compararTexto(esperados, textoLeido(r.texto));
}

/**
 * Genera con Gemini una foto de un producto a partir de la suya. La usan el Asistente de IA de Gestión de IDs y Prepublicación. Las informativas (beneficios, ingredientes y cómo se usa)
 * llevan texto: se limpia, se rechaza lo que promete curar o tratar algo, y la imagen se lee con la IA de texto; si salió mal escrita, se genera una vez más avisando qué línea falló.
 * `deGemini` marca los errores del modelo, que quien llama puede anotar.
 */
export async function generarFotoProducto(
  supabase: SupabaseClient,
  e: { nombre: string; fotoUrl: string; foto: Pick<FotoPlan, "tipo" | "titulo" | "instruccion"> & Partial<FotoPlan>; textos: unknown[]; consumo: Consumo },
): Promise<FotoGenerada | { error: string; deGemini?: true }> {
  const textos = normalizarTextos(e.foto.tipo, e.textos as string[]);
  const riesgosa = lineaRiesgosa(textos);
  if (riesgosa) return { error: `«${riesgosa}» promete curar, tratar o garantizar algo: escríbelo como apoyo o bienestar.` };
  const referencia = await referenciaDe(e.fotoUrl);
  if (!referencia) return { error: "No se pudo leer la foto del producto." };

  const { estilos } = await cargarEstilos(supabase);
  const prompt = promptFoto({ nombre: e.nombre }, { ruta: null, error: null, ...e.foto, textos }, 1, estilos);
  const primera = await generarImagen(prompt, [referencia], "1:1", e.consumo("foto"));
  if ("error" in primera) return { error: primera.error, deGemini: true };
  let bytes = aBytes(primera.base64);
  let tipo = detectarImagen(bytes.slice(0, 64));
  if (!tipo) return { error: "Gemini devolvió algo que no es una imagen." };

  let textoOk: boolean | null = null;
  if (textos.length) {
    const leer = (base64: string, mime: string) => textoBienEscrito(`data:${mime};base64,${base64}`, textos, e.consumo("foto_texto"));
    let veredicto = await leer(primera.base64, tipo.tipo);
    if (veredicto && !veredicto.ok) {
      const segunda = await generarImagen(`${prompt}\n${avisoDeReintento(veredicto.faltantes)}`, [referencia], "1:1", e.consumo("foto"));
      if (!("error" in segunda)) {
        const bytes2 = aBytes(segunda.base64);
        const tipo2 = detectarImagen(bytes2.slice(0, 64));
        if (tipo2) {
          bytes = bytes2;
          tipo = tipo2;
          veredicto = await leer(segunda.base64, tipo2.tipo);
        }
      }
    }
    textoOk = veredicto ? veredicto.ok : null;
  }
  return { bytes, tipo: tipo.tipo, extension: tipo.extension, textos, textoOk };
}

/** «Editar con IA»: cambia en una foto solo lo que se pide y deja el producto igual. */
export async function editarFotoProducto(e: { fotoUrl: string; cambio: string; consumo: Consumo }): Promise<Pick<FotoGenerada, "bytes" | "tipo" | "extension"> | { error: string }> {
  const referencia = await referenciaDe(e.fotoUrl);
  if (!referencia) return { error: "No se pudo leer la foto." };
  const r = await generarImagen(
    `Edita la imagen adjunta, que es la foto de un producto para una tienda. Haz solo este cambio: ${e.cambio}\nEl producto, su envase, su etiqueta, sus letras, sus colores y sus proporciones quedan exactamente iguales. No agregues logos, precios, sellos ni texto que no se pida. Devuelve una sola imagen cuadrada, nítida y realista.`,
    [referencia],
    "1:1",
    e.consumo("foto"),
  );
  if ("error" in r) return { error: r.error };
  const bytes = aBytes(r.base64);
  const tipo = detectarImagen(bytes.slice(0, 64));
  return tipo ? { bytes, tipo: tipo.tipo, extension: tipo.extension } : { error: "Gemini devolvió algo que no es una imagen." };
}
