import { EncabezadoPagina } from "@/components/ui/encabezado-pagina";
import { Pagina } from "@/components/ui/pagina";
import { requireModulo } from "@/lib/auth";
import { getPaisActual } from "@/lib/pais";
import { hoyEnPanama } from "@/lib/meta-ads/sincronizar";
import { usoDelMes, type Tope } from "@/lib/productos-test/automatico";
import { createServiceClient } from "@/lib/supabase/server";
import { VistaEnCurso, type TestEnCurso, type TestDecidido } from "./vista-en-curso";

export const metadata = { title: "En curso" };

export const dynamic = "force-dynamic";

const num = (v: unknown): number | null => (v === null || v === undefined || v === "" ? null : Number(v));

/**
 * Test productos › En curso (14 dic 2026): los tests que están corriendo, con lo que el sistema lee de Meta cada 15
 * minutos y el aviso de cuándo pausarlos; lo que el sistema ya decidió (winner o fallido) y el cupo del mes.
 */
export default async function EnCursoPage() {
  const usuario = await requireModulo("productos-test");
  const supabase = createServiceClient();
  const pais = await getPaisActual(supabase);
  const hoy = hoyEnPanama();
  const mes = hoy.slice(0, 7);
  // Lo decidido en los últimos 7 días (desde la medianoche de hace 7 días).
  const hace7 = new Date(Date.parse(`${hoy}T00:00:00-05:00`) - 7 * 86_400_000).toISOString();

  const metricas = "metrica_gasto, metrica_compras, metrica_cpa, metrica_ctr, metrica_hook_rate, metrica_cvr";
  const [curso, decididos, delMes, tope] = await Promise.all([
    supabase.from("wms_productos_test").select(`id, nombre, campana_url, fecha_test, meta_leido_en, meta_error, ${metricas}`).eq("pais_id", pais.id).eq("estado", "testeando").order("fecha_test", { ascending: false }),
    supabase.from("wms_productos_test").select(`id, nombre, estado, decidido_automatico_en, ${metricas}`).eq("pais_id", pais.id).gte("decidido_automatico_en", hace7).order("decidido_automatico_en", { ascending: false }),
    supabase.from("wms_productos_test").select("fecha_test, estado, metrica_gasto").eq("pais_id", pais.id).gte("fecha_test", `${mes}-01`),
    supabase.from("testing_topes").select("tests_mes, gasto_mes, actualizado_por_nombre, actualizado_en").eq("pais_id", pais.id).maybeSingle(),
  ]);

  // Sin la migración 1019, las columnas nuevas no existen: se lee lo de siempre y la pantalla avisa.
  const falta1019 = Boolean(curso.error || decididos.error || tope.error);
  const filasCurso = falta1019
    ? ((await supabase.from("wms_productos_test").select(`id, nombre, campana_url, fecha_test, ${metricas}`).eq("pais_id", pais.id).eq("estado", "testeando")).data ?? [])
    : (curso.data ?? []);

  const enCurso: TestEnCurso[] = filasCurso.map((t: Record<string, unknown>) => ({
    id: String(t.id),
    nombre: String(t.nombre),
    campanaUrl: (t.campana_url as string | null) ?? null,
    fechaTest: (t.fecha_test as string | null) ?? null,
    leidoEn: (t.meta_leido_en as string | null) ?? null,
    error: (t.meta_error as string | null) ?? null,
    gasto: num(t.metrica_gasto),
    compras: num(t.metrica_compras),
    cpa: num(t.metrica_cpa),
    ctr: num(t.metrica_ctr),
    hookRate: num(t.metrica_hook_rate),
    cvr: num(t.metrica_cvr),
  }));
  const ultimos: TestDecidido[] = (decididos.data ?? []).map((t: Record<string, unknown>) => ({
    id: String(t.id),
    nombre: String(t.nombre),
    estado: String(t.estado),
    decididoEn: String(t.decidido_automatico_en),
    gasto: num(t.metrica_gasto),
    compras: num(t.metrica_compras),
    cpa: num(t.metrica_cpa),
  }));
  const uso = usoDelMes(
    (delMes.data ?? []).map((t: Record<string, unknown>) => ({ fechaTest: (t.fecha_test as string | null) ?? null, estado: String(t.estado), gasto: num(t.metrica_gasto) })),
    mes,
  );
  const topeMes: Tope = { tests: num(tope.data?.tests_mes), gasto: num(tope.data?.gasto_mes) };

  return (
    <Pagina ancho="ancha" className="flex flex-col gap-6">
      <EncabezadoPagina titulo={`En curso ${pais.codigo}`} oculto />
      <VistaEnCurso
        hoy={hoy}
        enCurso={enCurso}
        decididos={ultimos}
        mes={mes}
        uso={uso}
        tope={topeMes}
        topeCambiadoPor={tope.data?.actualizado_por_nombre ?? null}
        falta1019={falta1019}
        puedeEscribir={!usuario.modulosSoloLectura.includes("productos-test")}
      />
    </Pagina>
  );
}
