// Test productos › lectura automática de los tests en curso (14 dic 2026). Para cada test en «Testeando» con el link de
// su campaña, pregunta a Meta cuánto lleva (gasto, compras, CTR, hook…) y lo escribe en el test, como antes lo hacía el
// equipo a mano. Cuando el test ya terminó (20 USD gastados, o la campaña pausada perdiendo), lo pasa a Winner o Fallido.
// Solo LEE Meta: nunca crea, pausa ni cambia una campaña. Lo corre el cron `/api/cron/testing` cada 15 minutos y el botón
// «Leer ahora» de la pestaña «En curso». Solo servidor.

import type { SupabaseClient } from "@supabase/supabase-js";
import { pedirMeta, pedirTodo, tokenDeMeta } from "@/lib/meta-ads/api";
import { sinResultados, sumar } from "@/lib/meta-ads/metricas";
import { resultadoDiaDe } from "@/lib/meta-ads/normalizar";
import { hoyEnPanama } from "@/lib/meta-ads/sincronizar";
import { ponerClaveSiFalta } from "@/lib/competencia/clave-automatica";
import { campanaDeUrl, decisionTest, fechaMinimaLectura, metricasDe } from "./automatico";
import { ESTADOS_WINNER_FILTRO, pasarTestsAFiltro } from "./pasar-a-filtro";

const CAMPOS_INSIGHTS = "ad_id,date_start,spend,impressions,inline_link_clicks,actions,action_values";

export interface ResumenLectura {
  tests: number;
  leidos: number;
  decididos: { id: string; nombre: string; estado: string }[];
  errores: { id: string; nombre: string; error: string }[];
  sinToken?: boolean;
}

interface FilaTest {
  id: string;
  nombre: string;
  sku_maestro_id: string | null;
  campana_url: string | null;
  meta_campana_id: string | null;
  fecha_test: string | null;
}

type Obj = Record<string, unknown>;

/** El id de la campaña: el guardado, el del link o, si el link solo trae el nombre, el de la campaña con ese nombre exacto en esa cuenta. */
async function idDeCampana(t: FilaTest, token: string, hasta: number): Promise<{ id: string | null; error: string | null }> {
  if (t.meta_campana_id) return { id: t.meta_campana_id, error: null };
  const c = campanaDeUrl(t.campana_url);
  if (c.campanaId) return { id: c.campanaId, error: null };
  if (!c.act || !c.nombre) return { id: null, error: "El link de la campaña no dice qué campaña es: pega el link de Ads Manager con la campaña seleccionada." };
  const r = await pedirMeta(
    `/${c.act}/campaigns`,
    { fields: "id,name,created_time", filtering: JSON.stringify([{ field: "name", operator: "EQUAL", value: c.nombre }]), limit: 10 },
    token,
    hasta,
  );
  if (!r.ok) return { id: null, error: r.error };
  const lista = ((r.datos as Obj).data as Obj[] | undefined) ?? [];
  if (!lista.length) return { id: null, error: `No hay ninguna campaña llamada «${c.nombre}» en la cuenta ${c.act}.` };
  // Si hay varias con el mismo nombre, la más reciente.
  const masNueva = [...lista].sort((a, b) => String(b.created_time ?? "").localeCompare(String(a.created_time ?? "")))[0];
  return { id: String(masNueva.id), error: null };
}

/**
 * Lee de Meta los tests en «Testeando» del país (o todos los países si no se dice) y los actualiza. Nunca lanza: lo que
 * falla queda escrito en el test (`meta_error`) y en el resumen.
 */
export async function leerTestsEnMeta(supabase: SupabaseClient, opciones: { paisId?: string; limiteMs?: number } = {}): Promise<ResumenLectura> {
  const hasta = Date.now() + (opciones.limiteMs ?? 100_000);
  const resumen: ResumenLectura = { tests: 0, leidos: 0, decididos: [], errores: [] };
  let consulta = supabase.from("wms_productos_test").select("id, nombre, sku_maestro_id, campana_url, meta_campana_id, fecha_test").eq("estado", "testeando").not("campana_url", "is", null)
    // Solo los de los últimos días (o sin fecha todavía): uno viejo quedó olvidado y lo cierra una persona.
    .or(`fecha_test.is.null,fecha_test.gte.${fechaMinimaLectura(hoyEnPanama())}`);
  if (opciones.paisId) consulta = consulta.eq("pais_id", opciones.paisId);
  const { data, error } = await consulta.order("meta_leido_en", { ascending: true, nullsFirst: true }).limit(60);
  if (error) {
    resumen.errores.push({ id: "", nombre: "", error: error.message });
    return resumen;
  }
  const tests = (data ?? []) as FilaTest[];
  resumen.tests = tests.length;
  if (!tests.length) return resumen;
  const token = await tokenDeMeta();
  if (!token) return { ...resumen, sinToken: true, errores: [{ id: "", nombre: "", error: "Falta la clave de Meta (META_ADS_ACCESS_TOKEN)." }] };

  for (const t of tests) {
    if (Date.now() > hasta) break;
    const ahora = new Date().toISOString();
    const fallar = async (mensaje: string) => {
      resumen.errores.push({ id: t.id, nombre: t.nombre, error: mensaje });
      await supabase.from("wms_productos_test").update({ meta_error: mensaje.slice(0, 500), meta_leido_en: ahora }).eq("id", t.id);
    };
    try {
      const { id, error: errorId } = await idDeCampana(t, token, hasta);
      if (!id) {
        await fallar(errorId ?? "No se encontró la campaña.");
        continue;
      }
      const campana = await pedirMeta(`/${id}`, { fields: "name,effective_status,created_time" }, token, hasta);
      if (!campana.ok) {
        await fallar(campana.error);
        continue;
      }
      const c = campana.datos as Obj;
      const activa = c.effective_status === "ACTIVE" || c.effective_status === "IN_PROCESS" || c.effective_status === "PENDING_REVIEW";
      const insights = await pedirTodo(`/${id}/insights`, { level: "ad", date_preset: "maximum", fields: CAMPOS_INSIGHTS, limit: 500 }, token, 5, hasta);
      if (insights.error && !insights.filas.length) {
        await fallar(insights.error);
        continue;
      }
      let r = sinResultados();
      for (const f of insights.filas) {
        const dia = resultadoDiaDe(f);
        if (dia) r = sumar(r, dia);
      }
      const m = metricasDe(r);
      const cambios: Obj = {
        meta_campana_id: id,
        meta_leido_en: ahora,
        meta_error: null,
        metrica_gasto: m.gasto,
        metrica_compras: m.compras,
        metrica_cpa: m.cpa,
        metrica_ctr: m.ctr,
        metrica_hook_rate: m.hookRate,
        metrica_cpm: m.cpm,
        metrica_cvr: m.cvr,
        metrica_efectividad: m.efectividad,
      };
      // Sin fecha de test, la del día en que se creó la campaña (la cuenta da la hora local: los 10 primeros caracteres son su fecha).
      const creada = typeof c.created_time === "string" ? c.created_time.slice(0, 10) : null;
      if (!t.fecha_test && creada && /^\d{4}-\d{2}-\d{2}$/.test(creada)) cambios.fecha_test = creada;
      const decision = decisionTest(m, activa);
      if (decision) {
        cambios.estado = decision;
        cambios.decidido_automatico_en = ahora;
      }
      // Solo si sigue en «Testeando»: si alguien lo cambió mientras se leía, manda lo de la persona.
      const { error: errorGuardar } = await supabase.from("wms_productos_test").update(cambios).eq("id", t.id).eq("estado", "testeando");
      if (errorGuardar) {
        resumen.errores.push({ id: t.id, nombre: t.nombre, error: errorGuardar.message });
        continue;
      }
      resumen.leidos++;
      if (decision === "winner") await ponerClaveSiFalta(supabase, t.sku_maestro_id, t.nombre);
      if (decision) resumen.decididos.push({ id: t.id, nombre: t.nombre, estado: decision });
    } catch (e) {
      await fallar(e instanceof Error ? e.message : "No se pudo leer Meta.");
    }
  }
  // Un winner decidido solo pasa a Filtro de productos para cotizarse (19 dic 2026), como si alguien lo hubiera guardado a mano.
  const winners = resumen.decididos.filter((d) => ESTADOS_WINNER_FILTRO.has(d.estado)).map((d) => d.id);
  if (winners.length) await pasarTestsAFiltro(supabase, { testIds: winners });
  return resumen;
}
