import { EncabezadoAF4 } from "@/components/af4/encabezado-af4";
import { EstadoVacioAF4 } from "@/components/af4/estado-af4";
import { Pagina } from "@/components/ui/pagina";
import { requireModulo } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase/server";
import { motivoNoRestaura, quienBorro } from "@/lib/finanzas/borrados";
import { cargarTiendasPermitidas } from "@/lib/finanzas/cargar-tiendas-permitidas";
import { mesesCerrados } from "@/lib/finanzas/guardar-libro";
import { puedeVerUnidad } from "@/lib/finanzas/tiendas-permitidas";
import { TablaBorrados, type FilaBorrado } from "./tabla-borrados";

export const metadata = { title: "Borrados" };

export const dynamic = "force-dynamic";

/** Cuántos borrados se muestran: los más recientes. */
const MAXIMO = 1000;

const enTrozos = <T,>(lista: T[], n: number): T[][] => Array.from({ length: Math.ceil(lista.length / n) }, (_, i) => lista.slice(i * n, (i + 1) * n));

export default async function BorradosPage() {
  const usuario = await requireModulo("libro-movimientos");
  const supabase = createServiceClient();
  const [permitidas, borrados, unidades, tipos, cerrados] = await Promise.all([
    cargarTiendasPermitidas(),
    supabase.from("fin_movimientos_borrados").select("id, movimiento_id, periodo, monto, descripcion, origen, fila, borrado_en, rol").order("borrado_en", { ascending: false }).limit(MAXIMO),
    supabase.from("fin_unidades").select("id, nombre"),
    supabase.from("fin_tipos").select("id, nombre"),
    mesesCerrados(supabase),
  ]);
  if (borrados.error) {
    return (
      <Pagina ancho="ancha" className="flex flex-col gap-6">
        <EncabezadoAF4 titulo="Borrados" imprimir={false} />
        <EstadoVacioAF4 titulo="Falta el registro de borrados">Correr la migración 1001 en Supabase.</EstadoVacioAF4>
      </Pagina>
    );
  }
  const nombreUnidad = new Map((unidades.data ?? []).map((u) => [u.id as string, u.nombre as string]));
  const nombreTipo = new Map((tipos.data ?? []).map((t) => [t.id as string, t.nombre as string]));
  const crudos = ((borrados.data ?? []) as Record<string, unknown>[])
    .map((b) => ({ b, fila: (b.fila ?? {}) as Record<string, unknown> }))
    .filter(({ fila }) => !permitidas || puedeVerUnidad(permitidas, String(fila.unidad_id ?? "")));
  // Cuáles ya volvieron al libro (mismo id) y cuáles volvió a crear el sistema (misma clave de origen).
  const ids = [...new Set(crudos.map(({ b }) => b.movimiento_id as string))];
  const claves = [...new Set(crudos.map(({ fila }) => fila.origen_clave).filter((c): c is string => typeof c === "string" && c.length > 0))];
  const [vivos, conClave] = await Promise.all([
    Promise.all(enTrozos(ids, 150).map((t) => supabase.from("fin_movimientos").select("id").in("id", t))),
    Promise.all(enTrozos(claves, 80).map((t) => supabase.from("fin_movimientos").select("origen_clave").in("origen_clave", t))),
  ]);
  const existentes = new Set(vivos.flatMap((r) => (r.data ?? []).map((m) => m.id as string)));
  const clavesVivas = new Set(conClave.flatMap((r) => (r.data ?? []).map((m) => m.origen_clave as string)));
  const filas: FilaBorrado[] = crudos.map(({ b, fila }) => {
    const periodo = b.periodo ? String(b.periodo).slice(0, 10) : typeof fila.periodo === "string" ? fila.periodo.slice(0, 10) : null;
    const movimientoId = b.movimiento_id as string;
    const motivo = motivoNoRestaura({ movimientoId, periodo, origenClave: typeof fila.origen_clave === "string" ? fila.origen_clave : null }, existentes, clavesVivas, cerrados);
    return {
      id: Number(b.id),
      borradoEn: String(b.borrado_en),
      mes: periodo ? periodo.slice(0, 7) : "",
      tienda: nombreUnidad.get(String(fila.unidad_id ?? "")) ?? "—",
      tipo: nombreTipo.get(String(fila.tipo_id ?? "")) ?? (typeof fila.tipo_texto === "string" && fila.tipo_texto ? fila.tipo_texto : "Sin tipo"),
      descripcion: String(b.descripcion ?? fila.descripcion ?? ""),
      monto: Number(b.monto ?? fila.monto ?? 0),
      origen: String(b.origen ?? fila.origen ?? ""),
      quien: quienBorro((b.rol as string | null) ?? null),
      estado: existentes.has(movimientoId) ? "En el libro" : "Borrado",
      motivo,
    };
  });
  return (
    <Pagina ancho="ancha" className="flex flex-col gap-6">
      <EncabezadoAF4 titulo="Borrados" imprimir={false} />
      <TablaBorrados filas={filas} puedeEscribir={!usuario.modulosSoloLectura.includes("libro-movimientos")} tope={(borrados.data ?? []).length >= MAXIMO ? MAXIMO : null} />
    </Pagina>
  );
}
