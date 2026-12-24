import "server-only";

// Tu Winner: lee con Gemini la etiqueta de la foto de cada ganador (24 dic 2026). Cada foto se lee una vez; las nuevas entran solas en el
// cron de Testing Lab (cada 15 minutos). Solo servidor (GEMINI_API_KEY). Nunca lanza: lo que falle se intenta en la próxima vuelta.

import type { SupabaseClient } from "@supabase/supabase-js";
import sharp from "sharp";
import { credenciales } from "@/lib/espacios/credenciales";
import { registrarConsumo } from "@/lib/ia/consumo";
import { costoTexto } from "@/lib/ia/precios";
import { descargarPublico } from "@/lib/seguridad/url-externa";
import { traerTodasConError } from "@/lib/supabase/paginar";
import { leerRespuestaFotos, PEDIDO_FOTOS, type FotoLeida } from "./foto-leida";

const MODELO = "gemini-3.5-flash-lite";
const POR_PEDIDO = 8;
const A_LA_VEZ = 4;
const MAX_BYTES_FOTO = 10 * 1024 * 1024;
const CONTEXTO = { operacion: "tuwinner_foto", modulo: "tu-winner" };

type Fila = { pais: string; dropi_id: string; foto_url: string; foto_leida: FotoLeida | null };
type Respuesta = { candidates?: { content?: { parts?: { text?: string }[] } }[]; usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number }; error?: { message?: string } };

/** Lee las fotos que faltan hasta que se acabe el tiempo. Devuelve cuántas leyó y cuántas quedan; todo en 0 si falta la migración 1219 o la clave. */
export async function leerFotosTuWinner(supabase: SupabaseClient, { limiteMs }: { limiteMs: number }): Promise<{ leidas: number; faltan: number; error?: string }> {
  const fin = Date.now() + limiteMs;
  const { data, error } = await traerTodasConError<Fila>((a, b) =>
    supabase.from("tuwinner_productos").select("pais, dropi_id, foto_url, foto_leida").eq("ganador", true).not("foto_url", "is", null).order("pais").order("dropi_id").range(a, b),
  );
  const cola = (data ?? []).filter((f) => f.foto_leida?.url !== f.foto_url);
  if (error || !cola.length) return { leidas: 0, faltan: 0 };
  const total = cola.length;
  const clave = (await credenciales()).GEMINI_API_KEY?.trim();
  if (!clave) return { leidas: 0, faltan: total, error: "Falta conectar Gemini." };
  const modelo = process.env.GEMINI_TEXT_MODEL?.trim() || MODELO;
  let leidas = 0;
  let falla: string | undefined;

  const leerGrupo = async (grupo: Fila[]) => {
    const fotos = (
      await Promise.all(
        grupo.map(async (fila) => {
          try {
            const d = await descargarPublico(fila.foto_url, MAX_BYTES_FOTO);
            if ("error" in d) return null;
            const jpg = await sharp(d.bytes).rotate().flatten({ background: "#ffffff" }).resize(512, 512, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 82 }).toBuffer();
            return { fila, base64: jpg.toString("base64") };
          } catch {
            return null;
          }
        }),
      )
    ).filter((x) => x !== null);
    if (!fotos.length) return;
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelo)}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": clave },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: PEDIDO_FOTOS }, ...fotos.flatMap((f, i) => [{ text: `Foto ${i + 1}` }, { inline_data: { mime_type: "image/jpeg", data: f.base64 } }])] }],
        generationConfig: { temperature: 0, responseMimeType: "application/json", maxOutputTokens: 4096 },
      }),
      signal: AbortSignal.timeout(30_000),
      cache: "no-store",
    });
    const json = (await r.json().catch(() => null)) as Respuesta | null;
    if (!r.ok) {
      // Sin crédito o sin permiso falla igual con todas: no se sigue pidiendo en esta vuelta.
      falla = json?.error?.message ?? `Gemini ${r.status}`;
      await registrarConsumo(CONTEXTO, { proveedor: "gemini", modelo, costoUsd: 0, ok: false, error: falla });
      return;
    }
    const uso = { tokensEntrada: json?.usageMetadata?.promptTokenCount ?? 0, tokensSalida: json?.usageMetadata?.candidatesTokenCount ?? 0 };
    await registrarConsumo(CONTEXTO, { proveedor: "gemini", modelo, ...uso, costoUsd: costoTexto(modelo, { ...uso, busquedas: 0 }), ok: true });
    const ahora = new Date().toISOString();
    const texto = (json?.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? "").join("");
    const respuestas = leerRespuestaFotos(texto, fotos.map((f) => f.fila.foto_url), ahora);
    await Promise.all(
      fotos.map(async ({ fila }, i) => {
        // Una foto que Gemini no contestó queda anotada en blanco: si no, se pagaría otra vez cada 15 minutos.
        const leida: FotoLeida = respuestas?.[i] ?? { url: fila.foto_url, marca: "", nombre: "", que_es: "", privada: false, leida_en: ahora };
        const { error: errGuardar } = await supabase.from("tuwinner_productos").update({ foto_leida: leida }).eq("pais", fila.pais).eq("dropi_id", fila.dropi_id);
        if (!errGuardar) leidas++;
      }),
    );
  };

  await Promise.all(
    Array.from({ length: A_LA_VEZ }, async () => {
      // El pedido puede tardar 30 s: no se empieza uno que no cabe.
      while (cola.length && !falla && Date.now() < fin - 32_000) {
        try {
          await leerGrupo(cola.splice(0, POR_PEDIDO));
        } catch {
          // Un grupo que no llega se lee en la próxima vuelta.
        }
      }
    }),
  );
  return { leidas, faltan: total - leidas, ...(falla ? { error: falla } : {}) };
}
