import type { SupabaseClient } from "@supabase/supabase-js";
import { registrarAuditoria } from "@/lib/auditoria";
import { hoyPanama } from "@/lib/af4/fecha";
import type { ParteReparto } from "@/lib/finanzas/reparto-elegido";
import { traerTodasLasFilas } from "@/lib/supabase/paginar";
import { comisionesDeMipos, mismasPartes, tiendaPrincipal, type LineaMipos } from "./comision-mipos";

const TIPO = "Comisiones bancarias";
const ORIGEN = "conciliacion";
// La misma llave de «Crear en el libro»: si una persona ya la creó, no se repite.
const clave = (huella: string) => `conc:${huella}`;
type Fila = Record<string, unknown>;

/**
 * Asienta en el Libro la comisión y el ITBMS de MiPOS, en la tienda de su depósito, y concilia esas líneas del banco. Si después se
 * corrige de qué tienda eran los pedidos, corrige también el gasto. No toca lo que una persona ya concilió o editó, ni un mes cerrado.
 */
export async function asentarComisionesMipos(supabase: SupabaseClient, cuentaIds: readonly string[], desde: string): Promise<number> {
  if (!cuentaIds.length) return 0;
  const lineas = await traerTodasLasFilas<Fila>((a, b) =>
    supabase.from("conc_lineas").select("id, cuenta_id, fecha, monto, descripcion, referencia, estado, huella").in("cuenta_id", cuentaIds as string[]).gte("fecha", desde).neq("estado", "ignorada").order("id").range(a, b),
  );
  if (!lineas.length) return 0;
  const filaDe = new Map(lineas.map((l) => [String(l.id), l]));
  const entradas = lineas.filter((l) => Number(l.monto) > 0).map((l) => String(l.id));
  const tiendasDe = new Map<string, Map<string, number>>();
  for (const t of trozos(entradas)) {
    const pagos = await traerTodasLasFilas<Fila>((a, b) => supabase.from("cob_pedidos").select("id, linea_id, unidad_id, cobrado, propina").in("linea_id", t).order("id").range(a, b));
    for (const p of pagos) {
      const suyas = tiendasDe.get(String(p.linea_id)) ?? new Map<string, number>();
      const unidad = String(p.unidad_id);
      suyas.set(unidad, (suyas.get(unidad) ?? 0) + Math.round((Number(p.cobrado) + Number(p.propina ?? 0)) * 100));
      tiendasDe.set(String(p.linea_id), suyas);
    }
  }
  const comisiones = comisionesDeMipos(
    lineas.map((l): LineaMipos => ({ id: String(l.id), fecha: String(l.fecha).slice(0, 10), monto: Number(l.monto), descripcion: String(l.descripcion ?? ""), referencia: l.referencia ? String(l.referencia) : null })),
    tiendasDe,
  );
  if (!comisiones.length) return 0;

  const [tipo, cerrados] = await Promise.all([
    supabase.from("fin_tipos").select("id").eq("nombre", TIPO).limit(1).maybeSingle(),
    supabase.from("fin_cierres").select("periodo").eq("estado", "cerrado"),
  ]);
  if (tipo.error || cerrados.error) throw new Error((tipo.error ?? cerrados.error)!.message);
  if (!tipo.data) throw new Error(`Falta el tipo «${TIPO}» en el Libro.`);
  const cerrado = new Set((cerrados.data ?? []).map((c) => String(c.periodo).slice(0, 7)));
  const abiertas = comisiones.filter((c) => !cerrado.has(c.linea.fecha.slice(0, 7)));

  const yaEsta = new Map<string, { id: string; unidad: string; mio: boolean; partes: ParteReparto[] }>();
  const conPropuestaDelLibro = new Set<string>();
  for (const t of trozos(abiertas.map((c) => c.linea.id))) {
    const [movs, pares] = await Promise.all([
      supabase.from("fin_movimientos").select("id, origen_clave, unidad_id, editado_a_mano").in("origen_clave", t.map((id) => clave(String(filaDe.get(id)!.huella)))),
      supabase.from("conc_pares").select("linea_id").in("linea_id", t).eq("clase", "movimiento").eq("estado", "sugerido"),
    ]);
    if (movs.error || pares.error) throw new Error((movs.error ?? pares.error)!.message);
    for (const p of pares.data ?? []) conPropuestaDelLibro.add(String(p.linea_id));
    const ids = (movs.data ?? []).map((m) => String(m.id));
    const reparto = ids.length ? await supabase.from("fin_movimiento_reparto").select("movimiento_id, unidad_id, porcentaje").in("movimiento_id", ids) : { data: [], error: null };
    if (reparto.error) throw new Error(reparto.error.message);
    for (const m of movs.data ?? []) {
      const partes = (reparto.data ?? []).filter((r) => r.movimiento_id === m.id).map((r) => ({ unidadId: String(r.unidad_id), porcentaje: Number(r.porcentaje) }));
      yaEsta.set(String(m.origen_clave), { id: String(m.id), unidad: String(m.unidad_id), mio: m.editado_a_mano !== true, partes: partes.length ? partes : [{ unidadId: String(m.unidad_id), porcentaje: 100 }] });
    }
  }

  let nuevas = 0;
  for (const { linea, partes } of abiertas) {
    const fila = filaDe.get(linea.id)!;
    const k = clave(String(fila.huella));
    const antes = yaEsta.get(k);
    const unidad = tiendaPrincipal(partes);
    if (antes && !antes.mio) continue;
    const libre = fila.estado === "pendiente" || fila.estado === "sugerida";
    // Ya hay un movimiento cargado por otro lado que puede ser este gasto: lo confirma una persona.
    if (!antes && (!libre || conPropuestaDelLibro.has(linea.id))) continue;
    let id = antes?.id;
    if (!id) {
      const { data, error } = await supabase
        .from("fin_movimientos")
        .insert({
          periodo: `${linea.fecha.slice(0, 7)}-01`,
          fecha_registro: hoyPanama(),
          fecha_pago: linea.fecha,
          unidad_id: unidad,
          tipo_id: tipo.data.id,
          descripcion: linea.descripcion.slice(0, 500),
          monto: Math.abs(linea.monto),
          en_eerr: true,
          en_flujo: true,
          cuenta_id: fila.cuenta_id,
          origen: ORIGEN,
          origen_clave: k,
        })
        .select("id")
        .single();
      // Dos cruces a la vez: el otro ya la creó.
      if (error?.code === "23505") continue;
      if (error) throw new Error(error.message);
      id = String(data.id);
    }
    if (!antes || !mismasPartes(antes.partes, partes)) {
      if (antes && antes.unidad !== unidad) await bien(supabase.from("fin_movimientos").update({ unidad_id: unidad }).eq("id", id));
      await bien(supabase.from("fin_movimiento_reparto").delete().eq("movimiento_id", id));
      if (partes.length > 1) await bien(supabase.from("fin_movimiento_reparto").insert(partes.map((p) => ({ movimiento_id: id, unidad_id: p.unidadId, porcentaje: p.porcentaje }))));
    }
    if (!libre) continue;
    const momento = new Date().toISOString();
    await bien(supabase.from("conc_pares").update({ estado: "descartado" }).eq("linea_id", linea.id).eq("estado", "sugerido"));
    await bien(
      supabase.from("conc_pares").insert({ linea_id: linea.id, clase: "movimiento", movimiento_id: id, monto: linea.monto, puntaje: 100, metodo: "exacto", grupo: `${linea.id}|creado`, detalle: "Comisión de MiPOS, en la tienda de su depósito", estado: "confirmado", auto: true, confirmado_en: momento }),
    );
    await bien(supabase.from("conc_lineas").update({ estado: "conciliada", conciliada_en: momento, conciliada_por: null, actualizado_en: momento }).eq("id", linea.id));
    nuevas++;
  }
  if (nuevas) await registrarAuditoria({ accion: "asentar_comision_mipos", entidad: "fin_movimientos", detalle: `${nuevas} ${nuevas === 1 ? "línea" : "líneas"} de comisión e ITBMS de MiPOS` });
  return nuevas;
}

async function bien(consulta: PromiseLike<{ error: { message: string } | null }>) {
  const { error } = await consulta;
  if (error) throw new Error(error.message);
}
function trozos<T>(lista: readonly T[], n = 100): T[][] {
  return Array.from({ length: Math.ceil(lista.length / n) }, (_, i) => lista.slice(i * n, (i + 1) * n));
}
