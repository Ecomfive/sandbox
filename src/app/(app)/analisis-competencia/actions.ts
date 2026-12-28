"use server";

import { SIN_ACCESO_PAIS } from "@/lib/seguridad/pais-acceso";
import { paisParaSeleccion } from "@/lib/testing/origen-seleccion-datos";
import { revalidatePath } from "next/cache";
import { registrarAuditoria } from "@/lib/auditoria";
import { requireModulo, requireModuloEscritura } from "@/lib/auth";
import { MOTIVO_A_MANO } from "@/lib/competencia/descartar";
import { getPaisActual } from "@/lib/pais";
import { getPlataformaActual } from "@/lib/plataforma-actual";
import { leerVerificacion } from "@/lib/imagen/ia-imagen";
import { MAX_POR_PEDIDO, pedidoCompararCompetencia } from "@/lib/competencia/verificar-ia";
import { pedirIA, proveedorTexto } from "@/lib/publicaciones/ia/proveedor";
import { cargarDatosCompetencia, TABLAS } from "./datos-competencia";
import type { ProductoC } from "./def-competencia";
import { createServiceClient } from "@/lib/supabase/server";
import { aDolares, monedaDePais, tasasUsd } from "@/lib/moneda/tipo-cambio";
import { ETIQUETA_REFERENCIA, motivoYaVisto } from "@/lib/scraping/cruces";
import { seParece, yaTuvimos } from "@/lib/scraping/ya-tuvimos";
import { traerTodasConError } from "@/lib/supabase/paginar";
import { cargarReferencias } from "@/lib/scraping/referencias";
import { esSuplemento } from "@/lib/testing/suplementos";
import { PAIS_DE_EFFI, sincronizarEffi, type ResumenLecturaEffi } from "@/lib/effi/sincronizar";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Marca alertas como vistas: las que se pasan o, sin ids, todas las del país y la plataforma de la barra. */
export async function marcarAlertasVistas(ids?: string[]): Promise<{ error?: string }> {
  await requireModuloEscritura("analisis-competencia");
  const supabase = createServiceClient();
  const pais = await getPaisActual(supabase);
  const plataforma = await getPlataformaActual(pais.codigo);
  const tabla = plataforma === "dropi" ? "competencia_alertas" : `${plataforma}_competencia_alertas`;
  let q = supabase.from(tabla).update({ vista: true }).eq("pais_id", pais.id).eq("vista", false);
  if (ids) {
    if (!ids.length || ids.length > 500 || !ids.every((i) => UUID.test(i))) return { error: "Selección no válida." };
    q = q.in("id", ids);
  }
  const { error } = await q;
  if (error) return { error: "No se pudieron marcar las alertas." };
  revalidatePath("/analisis-competencia");
  return {};
}

/**
 * «Actualizar nuestros precios desde Effi» (7 nov 2026, pedido de Hernán): la misma lectura de la API que corre cada día, que además pone al día nuestros precios en el análisis. Los de la
 * competencia no están en la API: siguen llegando con la lectura del catálogo. Solo consulta Effi.
 */
export async function actualizarPreciosEffi(): Promise<{ resumen?: ResumenLecturaEffi; error?: string }> {
  await requireModuloEscritura("analisis-competencia");
  const supabase = createServiceClient();
  const pais = await getPaisActual(supabase);
  if (pais.codigo !== PAIS_DE_EFFI) return { error: "Effi es de Costa Rica: elige ese país arriba." };
  try {
    const resumen = await sincronizarEffi(supabase);
    revalidatePath("/analisis-competencia", "layout");
    return { resumen };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudo leer Effi." };
  }
}

/** Cuántos productos nuestros (con sus dudosos) revisa la IA en cada pulsación: así la acción termina a tiempo. */
const POR_TANDA = 6;

/**
 * La IA con visión revisa los pares dudosos del país y la plataforma de la barra (7 nov 2026, pedido de Hernán: «también debes tomar en cuenta las fotos»): por cada
 * producto nuestro, sus dudosos con foto, y guarda el veredicto de cada par (migración 0246). Una tanda por pulsación; lo que queda se revisa con la siguiente.
 */
export async function revisarDudososConIA(): Promise<{ error: string } | { revisados: number; mismos: number; parecidos: number; distintos: number; quedan: number }> {
  const usuario = await requireModuloEscritura("analisis-competencia");
  if (!(await proveedorTexto())) return { error: "No hay una IA conectada (la clave OPENAI_API_KEY o ANTHROPIC_API_KEY en Vercel)." };
  const supabase = createServiceClient();
  const pais = await getPaisActual(supabase);
  const plataforma = await getPlataformaActual(pais.codigo);
  const datos = await cargarDatosCompetencia(supabase, pais, plataforma);
  if (!datos) return { error: "No se pudo cargar el análisis." };
  const porId = new Map(datos.productos.map((p) => [p.id, p]));
  const grupos = new Map<string, ProductoC[]>();
  for (const p of datos.productos) {
    if (!p.dudosoDe || p.revision || p.estado !== "activo" || !p.foto || !porId.get(p.dudosoDe)?.foto) continue;
    grupos.set(p.dudosoDe, [...(grupos.get(p.dudosoDe) ?? []), p]);
  }
  const tanda = [...grupos].slice(0, POR_TANDA);
  const consumo = { operacion: "competencia_dudosos", modulo: "analisis-competencia", usuario: { id: usuario.id, nombre: usuario.nombre, email: usuario.email } };
  const filas: { plataforma: string; producto_id: string; nuestro_id: string; veredicto: string; motivo: string | null; creado_por: string }[] = [];
  let fallos = 0;
  await Promise.all(
    tanda.map(async ([nuestroId, otros]) => {
      const nuestro = porId.get(nuestroId)!;
      const lista = otros.slice(0, MAX_POR_PEDIDO);
      const r = await pedirIA(pedidoCompararCompetencia({ nombre: nuestro.nombre, foto: nuestro.foto! }, lista.map((o) => ({ nombre: o.nombre, foto: o.foto! }))), false, consumo);
      if (!("texto" in r)) return void fallos++;
      for (const v of leerVerificacion(r.texto, lista.length)) {
        filas.push({ plataforma, producto_id: lista[v.n - 1].id, nuestro_id: nuestroId, veredicto: v.veredicto, motivo: v.motivo, creado_por: usuario.id });
      }
    }),
  );
  if (!filas.length) return { error: fallos ? "La IA no respondió. Prueba de nuevo en un momento." : "No hay pares dudosos con foto para revisar." };
  const { error } = await supabase.from("competencia_verificaciones").upsert(filas, { onConflict: "plataforma,producto_id,nuestro_id" });
  if (error) return { error: "No se pudo guardar lo que dijo la IA (¿falta la migración 0246?)." };
  revalidatePath("/analisis-competencia");
  revalidatePath("/analisis-competencia/resumen");
  const cuenta = (v: string) => filas.filter((f) => f.veredicto === v).length;
  return { revisados: filas.length, mismos: cuenta("mismo"), parecidos: cuenta("parecido"), distintos: cuenta("distinto"), quedan: Math.max(0, datos.dudososSinRevisar - filas.length) };
}

/**
 * «Es el mismo» / «No es el mismo» de un producto de la competencia frente a uno nuestro (8 nov 2026, pedido de Alcides: los dudosos se confirman o se quitan a
 * mano, como en la ficha de Gestión de IDs Dropi). Guarda el veredicto del par en `competencia_verificaciones` (migración 0246) para la plataforma de la barra:
 * «mismo» lo cuenta como igual (precio, posición, alertas), «distinto» lo quita. Con `null` borra el veredicto y el par vuelve a la regla de nombres y fotos.
 * La IA no vuelve a revisar un par con veredicto.
 */
export async function decidirParCompetencia(productoId: string, nuestroId: string, veredicto: "mismo" | "distinto" | null): Promise<{ error?: string; detalle?: string }> {
  const usuario = await requireModuloEscritura("analisis-competencia");
  if (!UUID.test(productoId) || !UUID.test(nuestroId) || (veredicto !== null && veredicto !== "mismo" && veredicto !== "distinto")) return { error: "Datos no válidos." };
  const supabase = createServiceClient();
  const pais = await getPaisActual(supabase);
  const plataforma = await getPlataformaActual(pais.codigo);
  const tabla = TABLAS[plataforma]?.productos;
  if (!tabla) return { error: "Esta plataforma todavía no tiene análisis de competencia." };
  const { data: filas } = await supabase.from(tabla).select("id, pais_id, es_nuestro, nombre, proveedor_nombre").in("id", [productoId, nuestroId]);
  const otro = (filas ?? []).find((f) => f.id === productoId);
  const nuestro = (filas ?? []).find((f) => f.id === nuestroId);
  if (!otro || otro.es_nuestro || otro.pais_id !== pais.id) return { error: "Ese producto de la competencia ya no está en el país elegido." };
  if (!nuestro || !nuestro.es_nuestro || nuestro.pais_id !== pais.id) return { error: "Nuestro producto ya no está en el país elegido." };
  const par = { plataforma, producto_id: productoId, nuestro_id: nuestroId };
  const { error } =
    veredicto === null
      ? await supabase.from("competencia_verificaciones").delete().match(par)
      : await supabase
          .from("competencia_verificaciones")
          .upsert({ ...par, veredicto, motivo: veredicto === "mismo" ? `Confirmado a mano (${usuario.nombre ?? "sin nombre"})` : `${MOTIVO_A_MANO} (${usuario.nombre ?? "sin nombre"})`, creado_por: usuario.id }, { onConflict: "plataforma,producto_id,nuestro_id" });
  if (error) return { error: "No se pudo guardar (¿falta la migración 0246?)." };
  await registrarAuditoria({
    accion: veredicto === "mismo" ? "competencia_es_el_mismo" : veredicto === "distinto" ? "competencia_no_es_el_mismo" : "competencia_volver_a_revisar",
    entidad: tabla,
    entidadId: productoId,
    detalle: `«${otro.nombre}» de ${otro.proveedor_nombre} frente a «${nuestro.nombre}» · ${pais.nombre}`,
  });
  revalidatePath("/analisis-competencia", "layout");
  revalidatePath("/publicaciones-dropi");
  return {
    detalle: veredicto === "mismo" ? `«${otro.nombre}» cuenta como el mismo producto.` : veredicto === "distinto" ? `«${otro.nombre}» ya no cuenta como competencia de «${nuestro.nombre}».` : `«${otro.nombre}» vuelve a la regla de nombres y fotos.`,
  };
}

/**
 * «A Selección» (15 dic 2026, pedido de Hernán): un producto de la competencia que no tenemos pasa a Selección de productos como candidato
 * para testear, con su código CO-0001. Lo que ya tenemos (igual a uno nuestro, en Producto, comprado, publicado o testeado) no entra:
 * dice dónde está. Si ya se mandó, devuelve su código.
 */
export async function enviarCompetenciaASeleccion(productoId: string): Promise<{ codigo: string } | { error: string }> {
  const u = await requireModuloEscritura("analisis-competencia");
  if (!u.modulos.includes("seleccion-productos") || u.modulosSoloLectura.includes("seleccion-productos")) return { error: "Tu rol no puede agregar a Selección de productos." };
  if (!UUID.test(productoId)) return { error: "Producto no válido." };
  const supabase = createServiceClient();
  const pais = await getPaisActual(supabase);
  const plataforma = await getPlataformaActual(pais.codigo);
  const t = TABLAS[plataforma];
  if (!t) return { error: "Plataforma no válida." };
  const clave = `${plataforma}|${productoId}`;
  const { data: ya, error: errYa } = await supabase.from("wms_seleccion_productos").select("codigo_fuente").eq("competencia_clave", clave).maybeSingle();
  if (errYa) return { error: "Falta correr en Supabase la migración 1031." };
  if (ya) return { codigo: ya.codigo_fuente as string };
  const { data: p } = await supabase
    .from(t.productos)
    .select("nombre, proveedor_nombre, precio, stock, categoria, foto_url, foto_huella, es_nuestro, igual_a, pais_id")
    .eq("id", productoId)
    .eq("pais_id", pais.id)
    .maybeSingle<{ nombre: string; proveedor_nombre: string | null; precio: number | null; stock: number | null; categoria: string | null; foto_url: string | null; foto_huella: string | null; es_nuestro: boolean; igual_a: string | null; pais_id: string }>();
  if (!p) return { error: "Ese producto ya no está en la competencia de este país." };
  if (p.es_nuestro) return { error: "Ese producto es nuestro." };
  if (p.igual_a) return { error: "Ya lo tenemos: es igual a uno de nuestros productos. Solo van a Selección los que no tenemos." };
  const [indice, { porUsd }, { data: codigo, error: errCodigo }] = await Promise.all([cargarReferencias(supabase), tasasUsd(supabase), supabase.rpc("wms_siguiente_codigo_fuente", { p_fuente: "competencia" })]);
  const visto = yaTuvimos(p.nombre, p.foto_huella, indice);
  if (visto) return { error: `${motivoYaVisto(visto)} Solo van a Selección los que no tenemos.` };
  const paisSeleccion = await paisParaSeleccion(supabase, u.paisesPermitidos, pais.id);
  if (!paisSeleccion) return { error: SIN_ACCESO_PAIS };
  if (errCodigo || !codigo) return { error: "No se pudo dar el código CO. ¿Ya se corrió la migración 1031?" };
  const moneda = monedaDePais(pais.codigo);
  const nombrePlataforma = { dropi: "Dropi", drop: "Drop", effi: "Effi", dunamixfy: "Dunamixfy", droplatam: "Droplatam" }[plataforma as string] ?? plataforma;
  const { data: fila, error: errCrear } = await supabase
    .from("wms_seleccion_productos")
    .insert({
      // Todo cae en el mismo panel (Panamá); de qué país vino queda en `competencia_clave` y en las notas.
      pais_id: paisSeleccion,
      nombre: p.nombre,
      estado: "seleccionado",
      fuente: "competencia",
      codigo_fuente: codigo as string,
      foto_url: p.foto_url,
      costo_proveedor: aDolares(p.precio === null ? null : Number(p.precio), moneda, porUsd),
      precio_original: p.precio,
      moneda_original: moneda,
      categoria: p.categoria?.split(",")[0]?.trim().slice(0, 80) || null,
      notas: `Competencia en ${nombrePlataforma} ${pais.codigo}: proveedor ${p.proveedor_nombre ?? "—"} · stock ${Number(p.stock ?? 0).toLocaleString("es-PA")}`,
      competencia_clave: clave,
      creado_por: u.id,
    })
    .select("id, codigo_fuente")
    .single();
  if (errCrear || !fila) return { error: errCrear?.code === "23505" ? "Ese producto ya está en Selección." : "No se pudo crear la fila en Selección." };
  await registrarAuditoria({ accion: "crear_seleccion", entidad: "wms_seleccion_productos", entidadId: fila.id as string, detalle: `${fila.codigo_fuente} · ${p.nombre} (desde la competencia en ${nombrePlataforma} ${pais.codigo})` });
  revalidatePath("/seleccion-productos");
  return { codigo: fila.codigo_fuente as string };
}

/**
 * Los suplementos de la competencia que ya tenemos por el nombre (15 dic 2026): el filtro «Suplementos que no tenemos» los saca con el mismo
 * cruce de Tu Winner y de «A Selección» (en Producto, comprado, publicado o testeado). Devuelve id del producto → dónde lo tenemos
 * (`tenemos`) o a qué nuestro se parece sin ser seguro (`parecen`): esos tampoco cuentan como nuevos, se revisan a mano (24 dic 2026).
 */
export async function suplementosQueYaTenemos(): Promise<{ tenemos: Record<string, string>; parecen: Record<string, string> } | { error: string }> {
  await requireModulo("analisis-competencia");
  const supabase = createServiceClient();
  const pais = await getPaisActual(supabase);
  const plataforma = await getPlataformaActual(pais.codigo);
  const t = TABLAS[plataforma];
  if (!t) return { error: "Plataforma no válida." };
  // Por páginas: con un tope suelto Supabase devolvía solo los primeros 1.000 y el resto salía como que no lo tenemos (24 dic 2026).
  const [{ data }, indice] = await Promise.all([
    traerTodasConError<{ id: string; nombre: string; categoria: string | null; foto_huella: string | null }>((a, b) =>
      supabase.from(t.productos).select("id, nombre, categoria, foto_huella").eq("pais_id", pais.id).eq("es_nuestro", false).eq("estado", "activo").order("id").range(a, b),
    ),
    cargarReferencias(supabase),
  ]);
  const tenemos: Record<string, string> = {};
  const parecen: Record<string, string> = {};
  for (const p of data ?? []) {
    if (!esSuplemento(p.nombre, p.categoria)) continue;
    const v = yaTuvimos(p.nombre, p.foto_huella, indice);
    const s = v ? null : seParece(p.nombre, p.foto_huella, indice);
    if (v) tenemos[p.id] = motivoYaVisto(v);
    else if (s) parecen[p.id] = `${ETIQUETA_REFERENCIA[s.tipo]}: «${s.nombre}»`;
  }
  return { tenemos, parecen };
}
