import type { SupabaseClient } from "@supabase/supabase-js";
import { descontinuadosEnPais } from "@/lib/producto/descontinuado-pais";
import { after } from "next/server";
import { tipoSegunDropi } from "@/lib/publicaciones/reservas-dropi";
import { tareaVisiblePara } from "@/lib/publicaciones/tareas";
import { accionesPublicacion, BODEGAS_CONOCIDAS_POR_PAIS, enDropi, esBodegaDropi, estaArchivada, necesitaRepublicar, vendePoco } from "@/lib/publicaciones/automatico";
import { normalizarDatosCrear, type OpcionesCrear } from "@/lib/publicaciones/crear-dropi";
import { monedaPublicaciones } from "@/lib/publicaciones/moneda";
import { cargarCambiosPrecio, cargarCompetidores, cargarNuestrosEnDropi, competidorMasBarato, competidorMinimo, competidoresEquivalentes, ultimoCambioDe } from "@/lib/publicaciones/competencia-publicaciones";
import { notaOptimizacion, revisarPublicacion } from "@/lib/publicaciones/optimizacion";
import { numeroPublicacion, revisionVencida } from "@/lib/publicaciones/publicacion";
import { estadoTarea, etiquetaRecomendacion, NO_EN_LIQUIDACION, NO_EN_PRIVADAS, pendientes, recomendar, recomendarOptimizacion, tareaCumplida, type Decision } from "@/lib/publicaciones/recomendaciones";
import { nivelMargen, type Reglas } from "@/lib/publicaciones/reglas";
import { cargarReglas, type ReglasGuardadas } from "@/lib/publicaciones/reglas-datos";
import { cargarEnCamino } from "@/lib/publicaciones/en-camino-datos";
import { enCaminoDeCompuesto, juntarEtapaCotizacion } from "@/lib/compras/en-camino";
import { cargarProductosProveedor } from "@/lib/publicaciones/proveedor-datos";
import { enDropiSinPublicacion, type ProductoSinPublicacion } from "@/lib/publicaciones/sin-publicacion";
import { grupoDe } from "@/lib/publicaciones/apagar-dropi";
import { masReciente } from "@/lib/publicaciones/cambio-precio";
import { cargarCambiosDropi, cargarPreciosAplicados } from "@/lib/publicaciones/cambios-dropi";
import { bodegaDePublicacion, bodegasDelPais, bodegasEnOrden, productoPrincipal, variacionesBajas, type ProductoProveedor } from "@/lib/publicaciones/sincronizar-dropi";
import { cargarSugerencias } from "@/lib/publicaciones/sugerencias";
import type { UsuarioActual } from "@/lib/auth";
import { ventasDePublicacion } from "@/lib/publicaciones/ventas";
import { cargarResumenVentas } from "@/lib/publicaciones/ventas-datos";
import { detectarPack } from "@/lib/publicaciones/vincular";
import { traerTodasConError } from "@/lib/supabase/paginar";
import { obtenerOpcionesSkuMaestro } from "@/lib/wms/skus-maestros";
import type { OpcionSkuMaestro } from "@/components/ui/selector-sku-maestro";
import { cargarVariantesYVinculos } from "@/lib/publicaciones/vincular-variaciones-db";
import { POCO_STOCK_VARIACION, type DecisionVista, type FilaPublicacion } from "./def-publicaciones";

const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
const idsDropi = (d: Fila) => (String(d.dropi_id ?? "").match(/\d{3,6}/g) ?? []).map(Number);

type Fila = Record<string, unknown> & { id: string };

/** Lo que el formulario de publicar en Dropi puede ofrecer: las categorías de nuestros productos en Dropi y las bodegas del proveedor (no la B280, que es de Dropi). */
function opcionesParaCrear(productos: Iterable<ProductoProveedor>, codigoPais: string): OpcionesCrear {
  const categorias = new Set<string>();
  const bodegas = new Map<number, string>();
  for (const b of BODEGAS_CONOCIDAS_POR_PAIS[codigoPais.toUpperCase()] ?? []) bodegas.set(b.id, b.nombre);
  for (const p of productos) {
    for (const c of p.categorias) if (c.trim()) categorias.add(c.trim());
    for (const b of p.bodegas) if (!esBodegaDropi(b.id)) bodegas.set(b.id, b.nombre);
  }
  return {
    categorias: [...categorias].sort((a, b) => a.localeCompare(b, "es")),
    bodegas: [...bodegas].map(([id, nombre]) => ({ id, nombre })).sort((a, b) => a.id - b.id),
  };
}

/**
 * Lo que ya no se marca a mano (21 oct 2026): cómo está en Dropi, si va a Archivados, el Tipo y qué necesita, a partir de las
 * ventas de Dropi del país (`ventas`, null si no hay carga), de la competencia y de las reglas. Si la publicación está en la
 * lectura de «Mis productos» (`prov`, 22 oct 2026), el estado y el tipo salen de ahí: es lo más reciente que dice Dropi.
 */
function automatico(
  d: Fila,
  ventas: Awaited<ReturnType<typeof cargarResumenVentas>>,
  competidores: Awaited<ReturnType<typeof cargarCompetidores>>,
  hoy: string,
  reglas: Reglas,
  prov: ProductoProveedor | null,
  /** El stock por ID de la última lectura de «Mis productos»: manda sobre el de la carga de ventas, que puede tener días. */
  stockActual: Map<number, number> | undefined,
): Pick<FilaPublicacion, "ventas" | "enDropi" | "archivada" | "tipoDropi" | "tipoEnDropi" | "acciones" | "competidorMasBarato" | "competidorMinimo"> {
  const ids = idsDropi(d);
  const v = ventas ? ventasDePublicacion(ids, ventas.resumen, stockActual) : null;
  const estadoDropi = prov
    ? prov.archivado
      ? "archivado"
      : "activo"
    : enDropi({ hayCarga: !!ventas, tieneId: ids.length > 0, dropi: v ? { activo: v.activoEnDropi } : null });
  const manualArchivada = d.estado === "archivado" || d.estado_publicacion === "archivado";
  // Desde el 24 oct 2026 el sistema manda (pedido de Hernán): el estado y el tipo se eligen en la ficha y lo anotado gana; lo que
  // reporta Dropi solo cuenta si la publicación no tiene nada anotado.
  const estadoAnotado = (d.estado_publicacion as string | null) ?? null;
  const archivada = estadoAnotado ? manualArchivada : estaArchivada(estadoDropi, manualArchivada);
  // Con la ficha de Dropi leída (migración 0254), `privated_product` dice si es un producto privado: una publicación pública con unidades reservadas a un correo
  // ya no cuenta como privada (8 nov 2026, PUB-0010). Sin ella, lo de la lista de «Mis productos», como antes.
  const tipoEnDropi: "publico" | "privado" | null = prov ? tipoSegunDropi({ privado: prov.privado, privadoProducto: prov.privadoProducto ?? null }) : v ? (v.privadoEnDropi ? "privado" : "publico") : null;
  const tipoLeido = d.tipo_publicacion === "publico" || d.tipo_publicacion === "privado" ? (d.tipo_publicacion as "publico" | "privado") : null;
  // Lo anotado manda, salvo un «Privado» que Dropi desmiente con su ficha: venía de la lista, que marcaba privadas las públicas con reserva.
  const tipoAnotado = tipoLeido === "privado" && prov?.privadoProducto === false ? "publico" : tipoLeido;
  const tipo = tipoAnotado ?? tipoEnDropi;
  const barato = competidorMasBarato({ nombre: d.nombre as string, precio: num(d.precio_venta), idsDropi: ids }, competidores);
  return {
    ventas: v,
    enDropi: estadoDropi,
    archivada,
    tipoDropi: tipo,
    tipoEnDropi,
    competidorMasBarato: barato,
    competidorMinimo: competidorMinimo({ nombre: d.nombre as string, idsDropi: ids }, competidores),
    acciones: accionesPublicacion(
      {
        archivada,
        // Primero la de Dropi (la primera venta); la anotada, solo si todavía no vendió.
        fechaPublicacion: v?.primeraVenta ?? ((d.fecha_publicacion as string | null) ?? null),
        primeraVenta: v?.primeraVenta ?? null,
        margen: num(d.margen),
        netas30: v ? v.netas30 : null,
        netas30Antes: v ? v.netas30Antes : null,
        // Solo si sigue privada: si Dropi ya la reporta pública, el nombre guardado es de antes.
        privatizadaA: tipo === "publico" ? null : ((d.privatizado_a as string | null) ?? "").trim() || null,
        competidorMasBarato: !!barato,
      },
      hoy,
      reglas,
    ),
  };
}

interface FilaDecision {
  id: string;
  publicacion_id: string;
  tipo: string;
  decision: Decision;
  nota: string | null;
  recomendacion: { titulo?: string; motivo?: string; datos?: { precio?: number | null }; actual?: { precio?: number | null } } | null;
  vigente_hasta: string;
  usuario_nombre: string | null;
  creado_en: string;
  responsable_id?: string | null;
  responsable_nombre?: string | null;
  plazo?: string | null;
  hecha_en?: string | null;
  hecha_por_nombre?: string | null;
  hecha_como?: "manual" | "dropi" | "producto" | null;
  hecha_nota?: string | null;
}

const COLUMNAS_DECISION = "id, publicacion_id, tipo, decision, nota, recomendacion, vigente_hasta, usuario_nombre, creado_en";
// Las de la tarea (migración 0128) van aparte: sin ella, las decisiones se leen igual, sin responsable ni plazo.
const COLUMNAS_TAREA = "responsable_id, responsable_nombre, plazo, hecha_en, hecha_por_nombre, hecha_como, hecha_nota";

/** Las decisiones de las recomendaciones de un país (migraciones 0127 y 0128), de la más nueva a la más vieja; sin la tabla, ninguna. */
async function cargarDecisiones(supabase: SupabaseClient, paisId: string, hoy: string): Promise<{ decisiones: DecisionVista[]; conTareas: boolean }> {
  const leer = (columnas: string) =>
    traerTodasConError<FilaDecision>((desde, hasta) =>
      supabase
        .from("dropi_publicaciones_decisiones")
        .select(`${columnas}, dropi_publicaciones!inner(pais_id)` as "*")
        .eq("dropi_publicaciones.pais_id", paisId)
        .order("creado_en", { ascending: false })
        .range(desde, hasta) as unknown as PromiseLike<{ data: FilaDecision[] | null; error: unknown }>,
    );
  let r = await leer(`${COLUMNAS_DECISION}, ${COLUMNAS_TAREA}`);
  const conTareas = !r.error;
  if (r.error) r = await leer(COLUMNAS_DECISION);
  const decisiones = (r.error ? [] : (r.data ?? [])).map<DecisionVista>((d) => {
    const hechaEn = d.hecha_en ?? null;
    const plazo = d.plazo ?? null;
    return {
      id: d.id,
      publicacionId: d.publicacion_id,
      tipo: d.tipo,
      decision: d.decision,
      nota: d.nota ?? "",
      titulo: d.recomendacion?.titulo ?? "",
      motivo: d.recomendacion?.motivo ?? "",
      vigenteHasta: d.vigente_hasta,
      usuario: d.usuario_nombre ?? "",
      fecha: d.creado_en,
      precioAntes: d.recomendacion?.actual?.precio ?? d.recomendacion?.datos?.precio ?? null,
      responsableId: d.responsable_id ?? null,
      responsable: d.responsable_nombre ?? "",
      plazo,
      hechaEn,
      hechaComo: d.hecha_como ?? null,
      hechaPor: d.hecha_por_nombre ?? "",
      hechaNota: d.hecha_nota ?? "",
      // Solo una aceptada con la migración 0128 es una tarea.
      estado: conTareas && d.decision === "aceptada" ? estadoTarea({ hechaEn, plazo }, hoy) : null,
    };
  });
  return { decisiones, conTareas };
}

/**
 * Guarda como hechas las tareas que el sistema detectó (Dropi ya muestra el precio, o el combo ya está publicado), después de
 * responder la página: solo las que siguen abiertas, y con su línea en la actividad a nombre del sistema.
 */
async function guardarCumplidas(supabase: SupabaseClient, cumplidas: { d: DecisionVista; nombre: string }[]) {
  for (const { d } of cumplidas) {
    await supabase
      .from("dropi_publicaciones_decisiones")
      .update({ hecha_en: d.hechaEn, hecha_por_nombre: "Sistema", hecha_como: d.hechaComo, hecha_nota: d.hechaNota })
      .eq("id", d.id)
      .is("hecha_en", null);
  }
  await supabase.from("historial_auditoria").insert(
    cumplidas.map(({ d }) => ({
      usuario_id: null,
      usuario_nombre: "Sistema",
      accion: "tarea_hecha_publicacion",
      entidad: "dropi_publicaciones",
      entidad_id: d.publicacionId,
      detalle: `Tarea hecha: ${d.titulo || etiquetaRecomendacion(d.tipo)} · ${d.hechaNota}`,
    })),
  );
}

/** Las personas activas del sistema, para elegir quién hace una tarea. */
export async function cargarPersonas(supabase: SupabaseClient): Promise<{ id: string; nombre: string }[]> {
  const { data } = await supabase.from("perfiles").select("id, nombre, email").eq("activo", true).order("nombre");
  return (data ?? []).map((p) => ({ id: p.id as string, nombre: ((p.nombre as string | null) || (p.email as string | null) || "Sin nombre").trim() }));
}

export interface DatosPublicaciones {
  filas: FilaPublicacion[];
  /** Lo que ofrece el formulario de publicar en Dropi (migración 0151): categorías y bodegas que ya se conocen de Dropi. */
  opcionesCrear: OpcionesCrear;
  opcionesSku: OpcionSkuMaestro[];
  corteVentas: string | null;
  /** Cuándo se leyó «Mis productos» de Dropi por última vez (bodegas, precio, tipo y estado); null si nunca. */
  leidoProveedor: string | null;
  /** Cuántos cambios del sistema esperan para aplicarse en Dropi (migración 0137). */
  pendientesDropi: number;
  /** Lo activo en Dropi (última lectura de «Mis productos») que no es de ninguna publicación del país, sin envíos ni seguros. */
  sinPublicacion: ProductoSinPublicacion[];
  reglas: ReglasGuardadas;
  /** Todas las decisiones del país (la más nueva primero), para la pestaña Recomendaciones. */
  decisiones: DecisionVista[];
  /** false si falta la migración 0128: se decide igual, pero sin responsable ni plazo. */
  conTareas: boolean;
  /** A quién se le puede asignar una tarea. */
  personas: { id: string; nombre: string }[];
}

/**
 * Las publicaciones de un país listas para la lista, la ficha y la pestaña Recomendaciones: lo guardado más lo calculado (Dropi,
 * competencia, reglas y recomendaciones pendientes). `null` si falta la migración 0116.
 */
export async function cargarPublicaciones(supabase: SupabaseClient, paisId: string, usuario: UsuarioActual): Promise<DatosPublicaciones | null> {
  const hoy = new Date().toLocaleDateString("en-CA", { timeZone: "America/Panama" });
  // La moneda del país, para los textos y el redondeo de las recomendaciones de precio (Costa Rica en colones).
  const codigoPaisP = Promise.resolve(supabase.from("paises").select("codigo").eq("id", paisId).maybeSingle()).then(({ data }) => String(data?.codigo ?? "PA"));
  const monedaPais = codigoPaisP.then((codigo) => monedaPublicaciones(codigo, {}));
  const [filasR, numerosR, reglas, { decisiones, conTareas }, personas] = await Promise.all([
    traerTodasConError<Fila>((desde, hasta) =>
      supabase
        .from("dropi_publicaciones")
        .select(
          "id, nombre, dropi_id, estado, estado_publicacion, tipo_publicacion, privatizado_a, privatizado_email, precio_venta, costo_mercancia, fulfillment, coste_real, utilidad, margen, estado_venta, ubicacion, estado_reposicion, competencia, fecha_publicacion, ultima_revision, proxima_revision, ultimo_cambio_precio, foto_url, responsable_id, relacionados, clickup_id, sku_maestro_id",
        )
        .eq("pais_id", paisId)
        .order("nombre")
        .range(desde, hasta),
    ),
    // El correlativo va aparte: sin la migración 0123 la columna no existe y la lista se carga igual, sin números.
    traerTodasConError<{ id: string; numero: number }>((desde, hasta) => supabase.from("dropi_publicaciones").select("id, numero").eq("pais_id", paisId).order("id").range(desde, hasta)),
    cargarReglas(supabase),
    cargarDecisiones(supabase, paisId, hoy),
    cargarPersonas(supabase),
  ]);
  if (filasR.error) return null;
  const numeroPorId = new Map(numerosR.error ? [] : (numerosR.data ?? []).map((n) => [n.id, Number(n.numero)]));
  // Las duplicadas (migración 0147) van aparte, igual que el correlativo: sin la migración, ninguna.
  const duplicadasR = await traerTodasConError<{ id: string; duplicada_de: string | null }>((desde, hasta) =>
    supabase.from("dropi_publicaciones").select("id, duplicada_de").eq("pais_id", paisId).not("duplicada_de", "is", null).order("id").range(desde, hasta),
  );
  const duplicadaDe = new Map(duplicadasR.error ? [] : (duplicadasR.data ?? []).map((n) => [n.id, n.duplicada_de as string]));
  // Las pausadas por falta de stock (migración 0165) van aparte, igual: sin la migración, ninguna.
  const pausadasR = await traerTodasConError<{ id: string; pausada_en: string | null }>((desde, hasta) =>
    supabase.from("dropi_publicaciones").select("id, pausada_en").eq("pais_id", paisId).not("pausada_en", "is", null).order("id").range(desde, hasta),
  );
  const pausadaEn = new Map(pausadasR.error ? [] : (pausadasR.data ?? []).map((n) => [n.id, n.pausada_en as string]));
  // Las que están en liquidación (migración 0174), igual: sin la migración, ninguna.
  const liquidacionR = await traerTodasConError<{ id: string; liquidacion_en: string | null }>((desde, hasta) =>
    supabase.from("dropi_publicaciones").select("id, liquidacion_en").eq("pais_id", paisId).not("liquidacion_en", "is", null).order("id").range(desde, hasta),
  );
  // Las tareas escritas a mano sin resolver ni archivar (migraciones 0175 y 0178), para la marca de la fila: sin la 0178 cuentan también las archivadas
  // (no hay) y sin la 0175, ninguna.
  const leerTareas = (sinArchivadas: boolean) =>
    traerTodasConError<{ publicacion_id: string; plazo: string | null; id: string; responsable_id: string | null; creado_por: string | null }>((desde, hasta) => {
      const q = supabase.from("dropi_publicaciones_tareas").select("publicacion_id, plazo, id, responsable_id, creado_por, dropi_publicaciones!inner(pais_id)").eq("dropi_publicaciones.pais_id", paisId).is("hecha_en", null);
      return (sinArchivadas ? q.is("archivada_en", null) : q).order("id").range(desde, hasta);
    });
  let tareasR = await leerTareas(true);
  if (tareasR.error) tareasR = await leerTareas(false);
  const tareasDe = new Map<string, { total: number; atrasadas: number }>();
  // Solo las que la persona ve (8 nov 2026: cada una las suyas; quien ve las de todos, todas).
  const { data: misOtras } = await supabase.from("dropi_tareas_responsables").select("tarea_id").eq("persona_id", usuario.id);
  const mias = new Set((misOtras ?? []).map((x) => x.tarea_id as string));
  for (const t of tareasR.error ? [] : (tareasR.data ?? [])) {
    if (!tareaVisiblePara({ responsableId: t.responsable_id, otrosIds: mias.has(t.id) ? [usuario.id] : [], creadoPor: t.creado_por }, usuario.id)) continue;
    const x = tareasDe.get(t.publicacion_id) ?? { total: 0, atrasadas: 0 };
    x.total++;
    if (t.plazo && t.plazo < hoy) x.atrasadas++;
    tareasDe.set(t.publicacion_id, x);
  }
  const liquidacionEn = new Map(liquidacionR.error ? [] : (liquidacionR.data ?? []).map((n) => [n.id, n.liquidacion_en as string]));
  // «Esperar un mes» de «Vende poco» (migración 0252), igual: sin la migración, ninguna espera.
  const esperasR = await traerTodasConError<{ id: string; vende_poco_espera_hasta: string; vende_poco_espera_nota: string | null; vende_poco_espera_por: string | null }>((desde, hasta) =>
    supabase.from("dropi_publicaciones").select("id, vende_poco_espera_hasta, vende_poco_espera_nota, vende_poco_espera_por").eq("pais_id", paisId).gt("vende_poco_espera_hasta", hoy).order("id").range(desde, hasta),
  );
  const esperaVendePoco = new Map(esperasR.error ? [] : (esperasR.data ?? []).map((n) => [n.id, { hasta: n.vende_poco_espera_hasta, nota: n.vende_poco_espera_nota, por: n.vende_poco_espera_por }]));
  // Los productos descontinuados en este país (migración 0211): sin la migración, ninguno.
  const descontinuados = await descontinuadosEnPais(supabase, paisId);

  const datos = filasR.data ?? [];
  const nombrePorId = new Map(datos.map((d) => [d.id, d.nombre as string]));
  // Las unidades por publicación (migración 1061) van aparte: sin la migración, todas valen 1 y la lista abre igual.
  const unidadesPorId = new Map<string, number>();
  const unidadesR = await supabase.from("dropi_publicaciones").select("id, unidades_publicacion").eq("pais_id", paisId).gt("unidades_publicacion", 1);
  if (!unidadesR.error) for (const x of unidadesR.data ?? []) unidadesPorId.set(x.id as string, Number(x.unidades_publicacion) || 1);
  // Los datos para Dropi de las «Sin publicar» (migración 0151) van aparte: sin la migración, ninguno.
  const datosBorradores = new Map<string, unknown>();
  const idsBorrador = datos.filter((d) => d.estado_publicacion === "borrador").map((d) => d.id);
  if (idsBorrador.length) {
    const b = await supabase.from("dropi_publicaciones").select("id, datos_dropi").in("id", idsBorrador);
    if (!b.error) for (const x of b.data ?? []) datosBorradores.set(x.id as string, x.datos_dropi);
  }
  const [{ skus, sugerencias, combosX2 }, opcionesSku, ventas, competidores, precios, enCaminoYCotizando, enDropiCatalogo, proveedor, cambiosDropi, preciosAplicados] = await Promise.all([
    cargarSugerencias(
      supabase,
      paisId,
      datos.map((d) => ({ id: d.id, nombre: d.nombre as string, dropiId: (d.dropi_id as string | null) ?? "", skuId: (d.sku_maestro_id as string | null) ?? null })),
    ),
    obtenerOpcionesSkuMaestro(supabase),
    cargarResumenVentas(supabase, paisId),
    cargarCompetidores(supabase, paisId),
    cargarCambiosPrecio(supabase, paisId),
    cargarEnCamino(supabase, paisId, usuario),
    cargarNuestrosEnDropi(supabase, paisId),
    cargarProductosProveedor(supabase, paisId),
    cargarCambiosDropi(supabase, paisId),
    cargarPreciosAplicados(supabase, paisId),
  ]);
  const { camino: enCaminoPorSku, cotizando: cotizandoPorSku, etapasCotizando } = enCaminoYCotizando;
  // Las variantes de cada producto y qué variación de Dropi va con cuál (migración 0261).
  const { variantesDe, vinculosDe } = await cargarVariantesYVinculos(supabase, paisId);
  const r = reglas.reglas;
  // Los componentes de los compuestos vinculados (packs y combos): lo que viene en camino de un compuesto es lo de sus componentes.
  const combos = [...new Set(datos.map((d) => d.sku_maestro_id as string | null).filter((id): id is string => !!id && skus.get(id)?.tipo === "combo"))];
  const componentesDe = new Map<string, { id: string; nombre: string; cantidad: number }[]>();
  if (combos.length) {
    const { data: comps } = await supabase.from("sku_maestro_componentes").select("combo_id, componente_id, cantidad, skus_maestros!sku_maestro_componentes_componente_id_fkey(nombre)").in("combo_id", combos);
    for (const c of comps ?? []) {
      const s = c.skus_maestros as unknown as { nombre: string } | { nombre: string }[] | null;
      const nombre = (Array.isArray(s) ? s[0]?.nombre : s?.nombre) ?? "Componente";
      componentesDe.set(c.combo_id as string, [...(componentesDe.get(c.combo_id as string) ?? []), { id: c.componente_id as string, nombre, cantidad: Number(c.cantidad) }]);
    }
  }
  const compuestoDe = new Map(combos.map((id) => [id, enCaminoDeCompuesto(componentesDe.get(id) ?? [], enCaminoPorSku)]));
  // La revisión de optimización: con lo que muestra Dropi (el primer ID que esté en el catálogo); si no se leyó, el título guardado.
  const monedaRevision = (await monedaPais).moneda;
  const revisionDe = (d: Fila): Pick<FilaPublicacion, "revisiones" | "nota" | "tituloDropi"> => {
    const cat = idsDropi(d).map((id) => enDropiCatalogo.get(id)).find((x) => !!x) ?? null;
    const revisiones = revisarPublicacion(
      {
        titulo: cat?.nombre ?? (d.nombre as string),
        categoria: cat?.categoria ?? null,
        precio: cat?.precio ?? num(d.precio_venta),
        precioSugerido: cat?.precioSugerido ?? null,
        moneda: monedaRevision,
        fotos: cat?.fotos ?? null,
        videos: cat?.videos ?? null,
        descripcionLargo: cat?.descripcionLargo ?? null,
        leidoEnDropi: !!cat,
        nombreProducto: d.sku_maestro_id ? (skus.get(d.sku_maestro_id as string)?.nombre ?? null) : null,
      },
      r,
    );
    return { revisiones, nota: notaOptimizacion(revisiones), tituloDropi: cat?.nombre ?? null };
  };
  // Las bodegas del país (las que aparecen en «Mis productos»): para deducir la de un producto que hoy no tiene stock.
  const bodegasPais = proveedor ? bodegasDelPais(proveedor.productos.values()) : [];
  const stockActual = proveedor ? new Map([...proveedor.productos.values()].map((p) => [p.id, p.stock])) : undefined;
  const decisionesDe = new Map<string, DecisionVista[]>();
  for (const d of decisiones) decisionesDe.set(d.publicacionId, [...(decisionesDe.get(d.publicacionId) ?? []), d]);

  const filas: FilaPublicacion[] = datos.map((d): FilaPublicacion => {
    const estado = d.estado as string;
    const proxima = (d.proxima_revision as string | null) ?? null;
    const compuesto = d.sku_maestro_id ? compuestoDe.get(d.sku_maestro_id as string) : undefined;
    const camino = compuesto ?? (d.sku_maestro_id ? enCaminoPorSku.get(d.sku_maestro_id as string) : undefined);
    const prov = proveedor ? productoPrincipal(idsDropi(d), proveedor.productos) : null;
    const original = duplicadaDe.get(d.id);
    const fila: FilaPublicacion = {
      id: d.id,
      numero: numeroPorId.get(d.id) ?? null,
      nombre: d.nombre as string,
      dropiId: (d.dropi_id as string | null) ?? "",
      estado,
      estadoPublicacion: (d.estado_publicacion as string | null) ?? null,
      tipo: (d.tipo_publicacion as string | null) ?? null,
      privatizadoA: (d.privatizado_a as string | null) ?? "",
      privatizadoEmail: (d.privatizado_email as string | null) ?? "",
      precioVenta: num(d.precio_venta),
      costoMercancia: num(d.costo_mercancia),
      fulfillment: num(d.fulfillment),
      costeReal: num(d.coste_real),
      utilidad: num(d.utilidad),
      margen: num(d.margen),
      nivelMargen: nivelMargen(num(d.margen), r),
      estadoVenta: (d.estado_venta as string | null) ?? null,
      ubicacion: (d.ubicacion as string | null) ?? null,
      estadoReposicion: (d.estado_reposicion as string | null) ?? null,
      competencia: (d.competencia as boolean | null) ?? null,
      fechaPublicacion: (d.fecha_publicacion as string | null) ?? null,
      ultimaRevision: (d.ultima_revision as string | null) ?? null,
      proximaRevision: proxima,
      ultimoCambioPrecio: (d.ultimo_cambio_precio as string | null) ?? null,
      // El más reciente entre lo que vio la lectura del catálogo y lo aplicado desde el sistema (30 oct 2026).
      cambioPrecioDropi: masReciente([ultimoCambioDe(idsDropi(d), precios.cambios), preciosAplicados.get(d.id as string)]),
      lecturaDropiDesde: precios.desde,
      revisionVencida: revisionVencida({ estado, proximaRevision: proxima }, hoy),
      // Sin foto propia, la del producto vinculado (pedido de Hernán, 23 oct 2026): así no queda el cuadro vacío.
      fotoUrl: (d.foto_url as string | null) ?? (d.sku_maestro_id ? (skus.get(d.sku_maestro_id as string)?.foto ?? null) : null),
      responsableId: (d.responsable_id as string | null) ?? null,
      relacionados: ((d.relacionados as string[] | null) ?? []).map((x) => nombrePorId.get(x)).filter((x): x is string => !!x),
      deClickup: !!d.clickup_id,
      sku: d.sku_maestro_id ? (skus.get(d.sku_maestro_id as string) ?? null) : null,
      unidadesPublicacion: unidadesPorId.get(d.id as string) ?? 1,
      sugerencia: sugerencias.get(d.id) ?? null,
      enCamino: camino?.unidades ?? 0,
      // Lo que todavía se cotiza (01 - Cotizar y 02 - Cotizado) del producto; de un compuesto, lo de sus componentes.
      enCotizacion: compuesto ? (componentesDe.get(d.sku_maestro_id as string) ?? []).reduce((t, c) => t + (cotizandoPorSku.get(c.id) ?? 0), 0) : d.sku_maestro_id ? (cotizandoPorSku.get(d.sku_maestro_id as string) ?? 0) : 0,
      etapaCotizacion: compuesto
        ? juntarEtapaCotizacion((componentesDe.get(d.sku_maestro_id as string) ?? []).map((c) => etapasCotizando.get(c.id)))
        : d.sku_maestro_id
          ? (etapasCotizando.get(d.sku_maestro_id as string) ?? null)
          : null,
      componentesCamino: compuesto?.componentes ?? null,
      llegadaCamino: camino?.llegada ?? null,
      sinFechaCamino: camino?.sinFecha ?? 0,
      sinEnvioCamino: camino?.sinEnvio ?? 0,
      recomendaciones: [],
      decisiones: decisionesDe.get(d.id) ?? [],
      bodegasDropi: prov ? bodegasEnOrden(prov.bodegas).map((b) => ({ id: b.id, nombre: b.nombre, stock: b.stock })) : null,
      stockPorId: (prov ? [prov, ...idsDropi(d).map((i) => proveedor?.productos.get(i)).filter((x) => !!x && x.id !== prov.id)] : [])
        .filter((x): x is NonNullable<typeof x> => !!x)
        .map((x) => ({
          id: x.id,
          archivado: x.archivado,
          stock: x.stock,
          bodegas: bodegasEnOrden(x.bodegas).map((b) => ({ id: b.id, nombre: b.nombre, stock: b.stock })),
          variable: x.tipo === "VARIABLE",
          variaciones: x.tipo === "VARIABLE" ? (x.variaciones ?? null) : null,
        })),
      stockProveedor: prov?.stock ?? null,
      stockPrivadoProveedor: prov?.stockPrivado ?? null,
      reservas: prov?.reservas ?? [],
      reservasPendientes: (cambiosDropi.reservando.get(d.id as string) ?? []).map(({ correo, unidades, nombre, error }) => ({ correo, unidades, nombre, error })),
      variacionesBajas: variacionesBajas(prov?.variaciones, POCO_STOCK_VARIACION),
      variantes: d.sku_maestro_id ? (variantesDe.get(d.sku_maestro_id as string) ?? []) : [],
      vinculosVariacion: Object.fromEntries(idsDropi(d).flatMap((id) => vinculosDe.get(id) ?? [])),
      leidoProveedor: proveedor?.leidoEn ?? null,
      cambioDropi: cambiosDropi.porPublicacion.get(d.id) ?? null,
      bodega: bodegaDePublicacion({ ubicacion: (d.ubicacion as string | null) ?? null, nombre: d.nombre as string }, prov, bodegasPais),
      ...revisionDe(d),
      ...automatico(d, ventas, competidores, hoy, r, prov, stockActual),
      // Con un apagado esperando «Aplicar en Dropi», en el sistema ya es una publicación apagada: va a Archivados y no genera acciones ni recomendaciones.
      ...(cambiosDropi.apagando.has(d.id as string) ? { archivada: true, acciones: [] as FilaPublicacion["acciones"] } : {}),
      apagadoPendiente: cambiosDropi.apagando.has(d.id as string),
      apagadoSinTocar: cambiosDropi.apagando.get(d.id as string) === 0,
      // Sin publicar (borrador): no existe en Dropi, así que no genera acciones ni recomendaciones.
      ...(d.estado_publicacion === "borrador" ? { acciones: [] as FilaPublicacion["acciones"] } : {}),
      sinPublicar: d.estado_publicacion === "borrador",
      publicarPendiente: cambiosDropi.creando.has(d.id as string),
      datosDropi: d.estado_publicacion === "borrador" ? normalizarDatosCrear(datosBorradores.get(d.id as string) ?? null) : null,
      archivadoPendiente: cambiosDropi.archivando.has(d.id as string) ? (cambiosDropi.archivando.get(d.id as string) ? "restaurar" : "archivar") : null,
      privatizaciones: cambiosDropi.privatizando.get(d.id as string) ?? [],
      stockPendiente: (cambiosDropi.ajustandoStock.get(d.id as string) ?? []).map(({ producto, bodega, nombreBodega, unidades, antes, firma, etiqueta }) => ({
        producto,
        bodega,
        nombreBodega,
        unidades,
        antes,
        firma: firma ?? null,
        etiqueta: etiqueta ?? null,
      })),
      duplicadaDe: null,
      pausadaDesde: pausadaEn.get(d.id as string) ?? null,
      liquidacionDesde: liquidacionEn.get(d.id as string) ?? null,
      vendePocoVuelve: null,
      vendePocoPor: null,
      vendePocoEspera: esperaVendePoco.get(d.id as string) ?? null,
      descontinuadoPais: !!d.sku_maestro_id && descontinuados.has(d.sku_maestro_id as string),
      tareasPendientes: tareasDe.get(d.id as string) ?? { total: 0, atrasadas: 0 },
      grupo: [],
      publicosDelProducto: [],
    };
    // Una duplicada (otra publicación con el mismo ID de Dropi) va a Archivados aunque Dropi diga activo, sin acciones.
    if (!original) return fila;
    return { ...fila, archivada: true, acciones: [], duplicadaDe: `${numeroPublicacion(numeroPorId.get(original))} · ${nombrePorId.get(original) ?? "otra publicación"}` };
  });

  // El grupo de cada producto (el público y sus privadas «P-MA …»), para apagarlas juntas.
  const paraApagar = filas.map((f) => ({ id: f.id, nombre: f.nombre, tipo: f.tipoEnDropi ?? f.tipoDropi, dropiId: f.dropiId, archivada: f.archivada }));
  const porIdFila = new Map(filas.map((f) => [f.id, f]));
  for (const f of filas)
    f.grupo = grupoDe({ id: f.id, nombre: f.nombre, tipo: f.tipoEnDropi ?? f.tipoDropi, dropiId: f.dropiId, archivada: f.archivada }, paraApagar).map((x) => {
      const o = porIdFila.get(x.id)!;
      return { id: x.id, nombre: x.nombre, dropiId: x.dropiId, archivada: x.archivada, tipo: o.tipoDropi, stock: o.stockProveedor, correo: o.privatizadoEmail, apagadoPendiente: o.apagadoPendiente, apagadoSinTocar: o.apagadoSinTocar };
    });
  // «Quitar privatización» (30 oct 2026): a qué públicos le puede devolver sus unidades cada privada: los de su grupo y los del mismo producto vinculado.
  for (const f of filas) {
    if (f.tipoDropi !== "privado") continue;
    f.publicosDelProducto = filas
      .filter((o) => o.id !== f.id && o.tipoDropi !== "privado" && !o.archivada && o.enDropi !== "archivado" && !o.duplicadaDe && !o.apagadoPendiente && o.dropiId.trim() !== "" && (f.grupo.some((g) => g.id === o.id) || (!!f.sku && o.sku?.id === f.sku.id)))
      .map((o) => ({ id: o.id, nombre: o.nombre, dropiId: o.dropiId, stock: o.stockProveedor }));
  }

  const moneda = await monedaPais;
  // Las recomendaciones van al final: el combo necesita saber qué compuestos ya están publicados (y no archivados) en el país.
  const publicados = new Set(filas.filter((f) => !f.archivada && f.sku).map((f) => f.sku!.id));
  const cumplidas: { d: DecisionVista; nombre: string }[] = [];
  for (const f of filas) {
    // Republicar: necesita la bodega de la fila (se conoce después de armarla).
    if (necesitaRepublicar({ archivada: f.archivada, enDropi: f.enDropi, bodegaId: f.bodega?.id ?? null, hayVentas: !!f.ventas, ultimaVenta: f.ventas?.ultimaVenta ?? null, publicadaDesde: f.fechaPublicacion ?? f.ventas?.primeraVenta ?? null, privada: f.tipoDropi === "privado", stock: f.stockProveedor ?? f.ventas?.stock ?? null, netas30: f.ventas?.netas30 ?? null, esperaHasta: f.vendePocoEspera?.hasta ?? null }, hoy, r))
      f.acciones = [...f.acciones, "republicar"];
    // Vende poco: también necesita el stock de la lectura de «Mis productos». Con un cambio de precio de menos de 30 días o «Esperar un mes», espera.
    if (!f.apagadoPendiente && !f.duplicadaDe && !f.sinPublicar) {
      const cambio = masReciente([f.cambioPrecioDropi, f.ultimoCambioPrecio ? { fecha: f.ultimoCambioPrecio } : null]);
      const vp = vendePoco({ archivada: f.archivada, enDropi: f.enDropi, netas30: f.ventas?.netas30 ?? null, stock: f.stockProveedor ?? f.ventas?.stock ?? null, publicadaDesde: f.fechaPublicacion ?? f.ventas?.primeraVenta ?? null, ultimoCambioPrecio: cambio?.fecha ?? null, esperaHasta: f.vendePocoEspera?.hasta ?? null }, hoy, r);
      if (vp.vende) f.acciones = [...f.acciones, "vende_poco"];
      else {
        f.vendePocoVuelve = vp.espera;
        f.vendePocoPor = vp.espera ? (vp.por ?? null) : null;
      }
    }
    const combo = f.sku ? combosX2.get(f.sku.id) : undefined;
    const comboPublicado = !!combo && publicados.has(combo.id);
    // Las tareas abiertas que los datos ya muestran hechas.
    const privada = f.tipoDropi === "privado";
    for (const d of f.decisiones) {
      if (d.estado !== "por_hacer" && d.estado !== "atrasada") continue;
      // Título y fotos no se trabajan en una privada: la tarea abierta se da de baja.
      if (privada && NO_EN_PRIVADAS.includes(d.tipo as (typeof NO_EN_PRIVADAS)[number])) {
        d.hechaEn = new Date().toISOString();
        d.hechaComo = "manual";
        d.hechaPor = "Sistema";
        d.hechaNota = "Dada de baja: no se trabaja en una publicación privada";
        d.estado = "hecha";
        cumplidas.push({ d, nombre: f.nombre });
        continue;
      }
      const c = tareaCumplida({ tipo: d.tipo, fecha: d.fecha, precioAntes: d.precioAntes }, { cambioPrecio: f.cambioPrecioDropi, comboPublicado, revisiones: f.revisiones }, monedaRevision);
      if (!c) continue;
      d.hechaEn = c.fecha ? `${c.fecha.slice(0, 10)}T12:00:00Z` : new Date().toISOString();
      d.hechaComo = c.como;
      d.hechaPor = "Sistema";
      d.hechaNota = c.detalle;
      d.estado = "hecha";
      cumplidas.push({ d, nombre: f.nombre });
    }
    const pack = detectarPack(f.nombre);
    const recs = recomendar(
      {
        archivada: f.archivada,
        esPack: pack.combo || pack.unidades !== null,
        precio: f.precioVenta,
        costo: f.costoMercancia,
        fulfillment: f.fulfillment,
        margen: f.margen,
        netas30: f.ventas?.netas30 ?? null,
        sku: f.sku ? { tipo: f.sku.tipo } : null,
        combo: combo ? { codigo: combo.codigo, publicado: comboPublicado } : null,
        competidorMasBarato: f.competidorMasBarato,
        competidorMinimo: f.competidorMinimo,
        competidores: competidoresEquivalentes({ nombre: f.nombre, idsDropi: idsDropi({ id: f.id, dropi_id: f.dropiId }) }, competidores),
      },
      r,
      moneda,
    );
    // En liquidación (28 oct 2026): sigue en margen bajo (la tarjeta la cuenta aparte, «/ N en liquidación»), pero no se recomienda subir el precio ni armar el combo.
    const recsVigentes = f.liquidacionDesde ? recs.filter((x) => !NO_EN_LIQUIDACION.includes(x.tipo)) : recs;
    f.recomendaciones = pendientes([...recsVigentes, ...recomendarOptimizacion(f.revisiones, f.archivada, privada)], f.decisiones, hoy);
  }
  if (cumplidas.length && conTareas) after(() => guardarCumplidas(supabase, cumplidas));

  const opcionesCrear = opcionesParaCrear(proveedor?.productos.values() ?? [], await codigoPaisP);
  const sinPublicacion = proveedor
    ? enDropiSinPublicacion(
        proveedor.productos.values(),
        filas.map((f) => ({ id: f.id, numero: f.numero, nombre: f.nombre, dropiId: f.dropiId, archivada: f.archivada })),
      )
    : [];
  return { filas, opcionesCrear, opcionesSku, corteVentas: ventas?.corte ?? null, leidoProveedor: proveedor?.leidoEn ?? null, pendientesDropi: cambiosDropi.pendientes, sinPublicacion, reglas, decisiones, conTareas, personas };
}
