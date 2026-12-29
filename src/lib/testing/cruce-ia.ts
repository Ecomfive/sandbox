import "server-only";

// Selección › «¿Lo tenemos?» › «Comparar con IA» (29 dic 2026): primero busca en la lista de lo nuestro cuáles podrían ser el mismo producto con otro
// nombre y después mira las fotos juntas. Solo servidor (GEMINI_API_KEY). Se pide a mano, con un botón: no corre sola.

import type { SupabaseClient } from "@supabase/supabase-js";
import sharp from "sharp";
import { credenciales } from "@/lib/espacios/credenciales";
import { registrarConsumo } from "@/lib/ia/consumo";
import { costoTexto } from "@/lib/ia/precios";
import { descargarPublico } from "@/lib/seguridad/url-externa";
import { textoDeFoto, type FotoLeida } from "@/lib/tuwinner/foto-leida";
import { leerNumeros, leerVeredicto, nombresParaIa, pedidoBuscar, PEDIDO_COMPARAR, type Cruce, type IndicesCruce, type VeredictoIa } from "./cruce";
import { fotosDe } from "./cruce-datos";

const MODELO = "gemini-3.5-flash-lite";
const CONTEXTO = { operacion: "seleccion_cruce", modulo: "seleccion-productos" };
type Parte = { text: string } | { inline_data: { mime_type: string; data: string } };
type Respuesta = { candidates?: { content?: { parts?: { text?: string }[] } }[]; usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number }; error?: { message?: string } };

async function foto(url: string | null | undefined): Promise<Parte | null> {
  if (!url) return null;
  try {
    const d = await descargarPublico(url, 10 * 1024 * 1024);
    if ("error" in d) return null;
    const jpg = await sharp(d.bytes).rotate().flatten({ background: "#ffffff" }).resize(768, 768, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 84 }).toBuffer();
    return { inline_data: { mime_type: "image/jpeg", data: jpg.toString("base64") } };
  } catch {
    return null;
  }
}

export async function compararConGemini(
  supabase: SupabaseClient,
  fila: { nombre: string; foto_url: string | null; etiqueta: FotoLeida | null; cruce: Cruce | null },
  indices: IndicesCruce,
): Promise<{ veredicto: VeredictoIa; costoUsd: number } | { error: string }> {
  const clave = (await credenciales()).GEMINI_API_KEY?.trim();
  if (!clave) return { error: "Falta conectar Gemini." };
  const modelo = process.env.GEMINI_CRUCE_MODEL?.trim() || MODELO;
  let costoUsd = 0;
  const pedir = async (partes: Parte[]): Promise<string> => {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelo)}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": clave },
      body: JSON.stringify({ contents: [{ role: "user", parts: partes }], generationConfig: { temperature: 0, responseMimeType: "application/json", maxOutputTokens: 4096 } }),
      signal: AbortSignal.timeout(45_000),
      cache: "no-store",
    });
    const json = (await r.json().catch(() => null)) as Respuesta | null;
    const u = json?.usageMetadata;
    const uso = { tokensEntrada: u?.promptTokenCount ?? 0, tokensSalida: (u?.candidatesTokenCount ?? 0) + (u?.thoughtsTokenCount ?? 0) };
    const costo = costoTexto(modelo, { ...uso, busquedas: 0 });
    const falla = r.ok ? null : (json?.error?.message ?? `Gemini ${r.status}`);
    await registrarConsumo(CONTEXTO, { proveedor: "gemini", modelo, ...uso, costoUsd: falla ? 0 : costo, ok: !falla, ...(falla ? { error: falla } : {}) });
    if (falla) throw new Error(falla);
    costoUsd += costo;
    return (json?.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? "").join("");
  };

  const suya = await foto(fila.foto_url);
  if (!suya) return { error: "No se pudo abrir la foto del producto: sin foto no se puede comparar." };
  const ahora = new Date().toISOString();
  try {
    const nuestros = nombresParaIa(indices);
    const elegidos = leerNumeros(await pedir([{ text: pedidoBuscar(fila.nombre, textoDeFoto(fila.etiqueta), nuestros.map((n) => n.nombre)) }, suya]), nuestros.length);
    if (!elegidos) return { error: "La IA no contestó bien. Prueba otra vez." };
    const candidatos = elegidos.map((i) => ({ lista: nuestros[i].lista, tipo: nuestros[i].tipo, refId: nuestros[i].id, nombre: nuestros[i].nombre }));
    if (fila.cruce && !candidatos.some((c) => c.nombre === fila.cruce!.nombre)) candidatos.unshift(fila.cruce);
    if (!candidatos.length) return { veredicto: { veredicto: "otro", nombre: "", motivo: `No encontró ninguno que pueda ser el mismo entre ${nuestros.length.toLocaleString("es-PA")} productos nuestros.`, en: ahora }, costoUsd };
    const urls = await fotosDe(supabase, indices, candidatos);
    const fotos = await Promise.all(candidatos.map((c) => foto(urls.get(c.refId))));
    const partes: Parte[] = [{ text: PEDIDO_COMPARAR }, { text: `Foto A: «${fila.nombre}»` }, suya];
    candidatos.forEach((c, i) => partes.push({ text: `Producto ${i + 1}: «${c.nombre}»${fotos[i] ? "" : " (sin foto: compara por el nombre; si no basta, hay duda)"}` }, ...(fotos[i] ? [fotos[i]!] : [])));
    const veredicto = leerVeredicto(await pedir(partes), candidatos.map((c) => c.nombre), ahora);
    return veredicto ? { veredicto, costoUsd } : { error: "La IA no contestó bien. Prueba otra vez." };
  } catch (e) {
    return { error: `La IA no pudo comparar: ${e instanceof Error ? e.message.slice(0, 160) : "inténtalo de nuevo"}` };
  }
}
