// Lee una cartera (por cobrar o por pagar) con sus abonos y la deja lista para la página: filas serializables con
// saldo, estado, antigüedad y vencimiento ya calculados (`cxc-cxp.ts`). Solo lectura; los permisos los decide quien llama.

import type { SupabaseClient } from "@supabase/supabase-js";
import { traerTodasConError } from "@/lib/supabase/paginar";
import { cargarPrestamosGrupo } from "./cargar-prestamos-grupo";
import { documentosDelGrupo, etiquetaSegmento, segmentoDeCartera, type Segmento } from "./financiamientos";
import { abonosPorCargo } from "./prestamos-grupo";
import {
  abonadoDe,
  antiguedad,
  diasVencido,
  estadoDe,
  estaVencido,
  saldoDe,
  tramoDe,
  vencimientoEfectivo,
  type Clase,
  type Estado,
  type EstadoManual,
  type Tramo,
} from "./cxc-cxp";

export interface AbonoFila {
  id: string;
  fecha: string | null;
  monto: number;
  metodo: string | null;
  referencia: string | null;
  cuenta: string | null;
  notas: string | null;
  origen: "manual" | "excel";
}

/** El país de un documento cuando no lo tiene escrito: el de su tienda o, si no, Panamá (la cartera nació de los Excel de Panamá). */
export const PAIS_PREDETERMINADO_CARTERA = "PA";

export interface FilaCartera {
  id: string;
  documento: string;
  contraparte: string;
  unidad: string;
  unidadId: string | null;
  fecha: string | null;
  vencimiento: string | null;
  vence: string | null;
  motivo: string;
  monto: number;
  abonado: number;
  saldo: number;
  estado: Estado;
  estadoManual: EstadoManual | null;
  motivoEstado: string | null;
  dias: number | null;
  tramo: Tramo;
  vencido: boolean;
  diasVencido: number;
  notas: string;
  notasExcel: string | null;
  /** «grupo»: lo que se deben las empresas del grupo (Préstamos del grupo); se ve aquí pero se trabaja allá. */
  origen: "manual" | "excel" | "dropi" | "tiendas" | "fulfillment" | "grupo";
  origenArchivo: string | null;
  origenHoja: string | null;
  abonos: AbonoFila[];
  segmento: Segmento;
  segmentoNombre: string;
  /** El país del documento (código). */
  pais: string;
  /** Lo escrito en el documento (sin lo deducido), para editarlo. */
  segmentoEscrito: Segmento | null;
  paisEscrito: string | null;
  /** Órdenes de compra de un documento del grupo. */
  ordenes: string[];
}

export interface Opcion {
  id: string;
  nombre: string;
}

type Uno<T> = T | T[] | null;
const uno = <T,>(v: Uno<T>): T | null => (Array.isArray(v) ? (v[0] ?? null) : v);

interface DocBase {
  id: string;
  documento: string | null;
  contraparte: string;
  unidad_id: string | null;
  fecha: string | null;
  vencimiento: string | null;
  motivo: string | null;
  monto: number | string;
  estado_manual: EstadoManual | null;
  motivo_estado: string | null;
  notas: string | null;
  notas_excel: string | null;
  origen: FilaCartera["origen"];
  origen_archivo: string | null;
  origen_hoja: string | null;
  segmento?: string | null;
  pais?: string | null;
  fin_unidades: Uno<{ nombre: string; pais?: string | null }>;
  fin_cartera_abonos: {
    id: string;
    fecha: string | null;
    monto: number | string;
    metodo: string | null;
    referencia: string | null;
    notas: string | null;
    origen: "manual" | "excel";
    fin_cuentas: Uno<{ nombre: string }>;
  }[] | null;
}

export type DatosCartera = { error: string } | { filas: FilaCartera[]; unidades: Opcion[]; cuentas: Opcion[]; contrapartes: string[]; conSegmentos: boolean };

const COLUMNAS_DOC =
  "id, documento, contraparte, unidad_id, fecha, vencimiento, motivo, monto, estado_manual, motivo_estado, notas, notas_excel, origen, origen_archivo, origen_hoja, fin_cartera_abonos(id, fecha, monto, metodo, referencia, notas, origen, fin_cuentas(nombre))";

/** `conGrupo`: suma lo que se deben las empresas del grupo (la pantalla de la cartera); el paquete bancario no lo lleva. */
export async function cargarCartera(supabase: SupabaseClient, clase: Clase, hoy: string, opciones: { conGrupo?: boolean } = {}): Promise<DatosCartera> {
  const leer = (columnas: string) =>
    traerTodasConError<DocBase>((desde, hasta) =>
      supabase
        .from("fin_cartera")
        .select(columnas)
        .eq("clase", clase)
        .order("fecha", { ascending: false, nullsFirst: false })
        .order("id")
        .range(desde, hasta) as unknown as PromiseLike<{ data: DocBase[] | null; error: unknown }>,
    );
  const [completo, unidades, cuentas, grupo, partesPais] = await Promise.all([
    leer(`${COLUMNAS_DOC}, segmento, pais, fin_unidades(nombre, pais)`),
    supabase.from("fin_unidades").select("id, nombre").eq("activo", true).neq("nombre", "SIN ASIGNAR").order("orden"),
    supabase.from("fin_cuentas").select("id, nombre").eq("activo", true).order("nombre"),
    opciones.conGrupo ? cargarPrestamosGrupo(supabase) : Promise.resolve(null),
    supabase.from("fin_grupo_partes").select("id, pais"),
  ]);
  // Sin la migración 0996, sin segmento ni país (todo es de Panamá).
  const conSegmentos = !completo.error && !partesPais.error;
  const docs = completo.error ? await leer(`${COLUMNAS_DOC}, fin_unidades(nombre)`) : completo;
  if (docs.error) return { error: "Falta correr la migración 0905 (cuentas por cobrar y por pagar) en Supabase." };

  const filas: FilaCartera[] = (docs.data ?? []).map((d) => {
    const abonos: AbonoFila[] = (d.fin_cartera_abonos ?? [])
      .map((a) => ({
        id: a.id,
        fecha: a.fecha,
        monto: Number(a.monto),
        metodo: a.metodo,
        referencia: a.referencia,
        cuenta: uno(a.fin_cuentas)?.nombre ?? null,
        notas: a.notas,
        origen: a.origen,
      }))
      .sort((a, b) => (a.fecha ?? "").localeCompare(b.fecha ?? ""));
    const base = { monto: Number(d.monto), fecha: d.fecha, vencimiento: d.vencimiento, estado_manual: d.estado_manual, abonos };
    const dias = antiguedad(d.fecha, hoy);
    return {
      id: d.id,
      documento: d.documento ?? "",
      contraparte: d.contraparte,
      unidad: uno(d.fin_unidades)?.nombre ?? "Sin tienda",
      unidadId: d.unidad_id,
      fecha: d.fecha,
      vencimiento: d.vencimiento,
      vence: vencimientoEfectivo(base),
      motivo: d.motivo ?? "",
      monto: base.monto,
      abonado: abonadoDe(base),
      saldo: saldoDe(base),
      estado: estadoDe(base),
      estadoManual: d.estado_manual,
      motivoEstado: d.motivo_estado,
      dias,
      tramo: tramoDe(dias),
      vencido: estaVencido(base, hoy),
      diasVencido: diasVencido(base, hoy),
      notas: d.notas ?? "",
      notasExcel: d.notas_excel,
      origen: d.origen,
      origenArchivo: d.origen_archivo,
      origenHoja: d.origen_hoja,
      abonos,
      segmento: segmentoDeCartera(d),
      segmentoNombre: etiquetaSegmento(segmentoDeCartera(d)),
      pais: d.pais ?? uno(d.fin_unidades)?.pais ?? PAIS_PREDETERMINADO_CARTERA,
      segmentoEscrito: (d.segmento as Segmento | null) ?? null,
      paisEscrito: d.pais ?? null,
      ordenes: [],
    };
  });
  const contrapartes = [...new Set(filas.map((f) => f.contraparte))].sort((a, b) => a.localeCompare(b));

  // Lo que se deben las empresas del grupo (préstamos entre países, financiamientos pagados por otro país, financistas):
  // cada préstamo o costo es una cuenta por cobrar del que prestó y una por pagar del que debe.
  if (conSegmentos && grupo) {
    const paisDe = new Map((partesPais.data ?? []).map((p) => [String(p.id), (p.pais as string | null) ?? null]));
    const partes = new Map(grupo.partes.map((p) => [p.id, { nombre: p.nombre, clase: p.clase, pais: paisDe.get(p.id) ?? null }]));
    const aplicados = abonosPorCargo(grupo.movs);
    for (const g of documentosDelGrupo(grupo.movs, partes, aplicados)) {
      if (g.clase !== clase) continue;
      const base = { monto: g.monto, fecha: g.fecha, vencimiento: g.vence, estado_manual: null, abonos: g.abonos };
      const dias = antiguedad(g.fecha, hoy);
      filas.push({
        id: g.id,
        documento: g.ordenes.length ? g.ordenes.slice(0, 3).join(", ") + (g.ordenes.length > 3 ? "…" : "") : g.concepto.slice(0, 60),
        contraparte: g.contraparte,
        unidad: "Préstamos del grupo",
        unidadId: null,
        fecha: g.fecha,
        vencimiento: g.vence,
        vence: vencimientoEfectivo(base),
        motivo: g.concepto,
        monto: g.monto,
        abonado: g.abonado,
        saldo: g.saldo,
        estado: estadoDe(base),
        estadoManual: null,
        motivoEstado: null,
        dias,
        tramo: tramoDe(dias),
        vencido: estaVencido(base, hoy),
        diasVencido: diasVencido(base, hoy),
        notas: "",
        notasExcel: null,
        origen: "grupo",
        origenArchivo: null,
        origenHoja: null,
        abonos: g.abonos.map((a, i) => ({ id: `${g.id}:${i}`, fecha: a.fecha, monto: a.monto, metodo: null, referencia: null, cuenta: null, notas: null, origen: "manual" as const })),
        segmento: g.segmento,
        segmentoNombre: etiquetaSegmento(g.segmento),
        pais: g.pais ?? PAIS_PREDETERMINADO_CARTERA,
        segmentoEscrito: null,
        paisEscrito: null,
        ordenes: g.ordenes,
      });
    }
  }
  return { filas, unidades: (unidades.data ?? []) as Opcion[], cuentas: (cuentas.data ?? []) as Opcion[], contrapartes, conSegmentos };
}
