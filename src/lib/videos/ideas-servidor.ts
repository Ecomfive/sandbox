// Pide las ideas a Claude y lee la página del producto. Solo servidor. Lo que contesta pasa por `leerIdeas` (con prueba) antes de guardarse.

import { registrarConsumo, type ContextoConsumo } from "@/lib/ia/consumo";
import { costoTexto } from "@/lib/ia/precios";
import { leerReferencia, sumarProductoShopify, urlProductoShopify } from "@/lib/landings/landing";
import { descargarPublico } from "@/lib/seguridad/url-externa";
import { ESQUEMA_IDEAS, leerIdeas, pedidoIdeas, textosDePagina, type EstiloParaIdeas, type FichaProducto, type Idea } from "./ideas";
import type { VentasParaIdeas } from "./aprendido";
import { clienteClaude, mensajeDeError, SIN_CLAVE } from "./nube";
import { limpio } from "./videos";

const MODELO_IDEAS = "claude-opus-5-6";
/** Títulos de páginas que piden entrar o probar que uno es humano: no son el nombre de un producto. */
const NO_ES_PRODUCTO = /captcha|just a moment|un momento|access denied|acceso denegado|robot|verif(y|ication|icaci[oó]n)|iniciar sesi[oó]n|inicia sesi[oó]n|\b(log ?in|sign ?in)\b|\b40[34]\b|not found|no encontrad/i;
const NAVEGADOR = { "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36", accept: "text/html,*/*" };

/** Hasta `cuantas` ideas que se pueden hacer. Si varias no sirven, pide otra vez solo las que faltan. Devuelve también lo que costó. */
export async function pensarIdeas(d: { ficha: FichaProducto; cuantas: number; estilos: EstiloParaIdeas[]; reglas: string[]; guiones?: string[]; ventas?: VentasParaIdeas | null; evitar: string[]; consumo: ContextoConsumo }): Promise<{ ideas: Idea[]; costoUsd: number; error?: string }> {
  const cliente = await clienteClaude();
  if (!cliente) return { ideas: [], costoUsd: 0, error: SIN_CLAVE };
  const ideas: Idea[] = [];
  let rechazado: string[] = [];
  let costoUsd = 0;
  let error: string | undefined;
  for (let vuelta = 0; vuelta < 2 && ideas.length < d.cuantas; vuelta++) {
    const evitar = [...d.evitar, ...ideas.map((i) => i.gancho)];
    const p = pedidoIdeas({ ...d, cuantas: d.cuantas - ideas.length, evitar, rechazado });
    try {
      const m = await cliente.beta.messages
        .stream({
          betas: ["server-side-fallback-2026-07-01"],
          fallbacks: "default",
          model: MODELO_IDEAS,
          max_tokens: 24_000,
          output_config: { effort: "medium", format: { type: "json_schema", schema: ESQUEMA_IDEAS as unknown as Record<string, unknown> } },
          system: p.sistema,
          messages: [{ role: "user", content: p.texto }],
        })
        .finalMessage();
      const tokensEntrada = m.usage.input_tokens + (m.usage.cache_read_input_tokens ?? 0) + (m.usage.cache_creation_input_tokens ?? 0);
      const costo = costoTexto(m.model, { tokensEntrada, tokensSalida: m.usage.output_tokens, busquedas: 0 });
      costoUsd += costo;
      const texto = m.content.map((b) => (b.type === "text" ? b.text : "")).join("");
      const sirve = m.stop_reason === "end_turn" && texto;
      await registrarConsumo(d.consumo, { proveedor: "anthropic", modelo: m.model, tokensEntrada, tokensSalida: m.usage.output_tokens, costoUsd: costo, ok: !!sirve, error: sirve ? null : String(m.stop_reason) });
      if (m.stop_reason === "refusal") return { ideas, costoUsd, error: "Claude no quiso escribir ideas para este producto." };
      if (!sirve) continue;
      const r = leerIdeas(JSON.parse(texto), d.estilos.map((e) => e.clave), evitar, d.cuantas - ideas.length);
      ideas.push(...r.ideas);
      rechazado = r.rechazado;
    } catch (e) {
      console.error("generador-videos ideas", e instanceof Error ? e.message : e);
      error = e instanceof SyntaxError ? undefined : mensajeDeError(e);
      if (error) break;
    }
  }
  return ideas.length ? { ideas, costoUsd } : { ideas, costoUsd, error: error ?? "Claude no devolvió ideas que se puedan usar. Vuelve a intentar." };
}

/** Lee la página de un producto (título, textos y foto principal). Son datos de afuera: solo se guardan como texto corto. */
export async function leerPagina(link: string): Promise<{ titulo: string; textos: string[]; imagenes: string[] } | { error: string }> {
  const [r, pj] = await Promise.all([
    descargarPublico(link, 6 * 1024 * 1024, NAVEGADOR),
    urlProductoShopify(link) ? descargarPublico(urlProductoShopify(link)!, 2 * 1024 * 1024, NAVEGADOR) : Promise.resolve({ error: "" }),
  ]);
  if ("error" in r) return { error: "No se pudo leer esa página. Revisa el link, espera un minuto o prueba con otro." };
  const html = new TextDecoder().decode(r.bytes);
  let lectura = leerReferencia(html, link);
  let descripcion = "";
  if (!("error" in pj)) {
    try {
      const json = JSON.parse(new TextDecoder().decode(pj.bytes)) as { title?: unknown; description?: unknown };
      lectura = sumarProductoShopify(lectura, json, link);
      if (typeof json.description === "string") descripcion = json.description;
      if (typeof json.title === "string" && json.title.trim()) lectura = { ...lectura, titulo: json.title };
    } catch {
      // Sin la ficha de Shopify basta con la página.
    }
  }
  const textos = [...new Set([...textosDePagina(descripcion), ...textosDePagina(html)])].slice(0, 60);
  const titulo = limpio((lectura.titulo ?? "").split(/\s[|–-]\s/)[0], 120);
  if (NO_ES_PRODUCTO.test(lectura.titulo ?? "")) return { error: "Esa página pide iniciar sesión o ya no existe. Prueba con otro link del producto." };
  return { titulo, textos, imagenes: lectura.imagenes };
}
