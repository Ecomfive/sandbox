// Análisis de competencia (Investigación, 14 oct 2026): guarda una lectura de todo el catálogo de Dropi de un país (la manda
// `scrapingCompetencia` de scripts/scraping-proveedores-navegador.js al receptor de scripts/scraping-proveedores.ts).
// Desde el 1 dic 2026 vive aquí (antes en scripts/competencia-guardar.ts) porque también la usa «Actualizar Dropi»: la extensión lee el catálogo con la
// sesión de proveedor (Dropi ya no responde 401) y el servidor lo guarda con esta misma función.
// Anota cada cambio (precio, stock, aparece, desaparece), empareja cada producto de la competencia con el nuestro igual
// (ECOMFIVE, por nombre y por foto) y deja las alertas en `competencia_alertas`. La primera búsqueda de un país no deja
// alertas: todo es nuevo.

import { recalcularResumenCompetencia } from "@/lib/competencia/resumen-productos";
import type { SupabaseClient } from "@supabase/supabase-js";
import { certezaIgual } from "./certeza";
import { armarAlertas, normalizarCompetencia, vigiladoDe, type NuevoVigilado, type ProductoAlerta, type VistoCompetencia } from "./analisis";
import { cargarReferencias } from "../scraping/referencias";
import { sincronizarReferentes } from "../scraping/sincronizar-referentes";
import { monedaDePais } from "../moneda/tipo-cambio";
import { comparar, type Evento, type ProductoGuardado } from "../scraping/comparar";
import { ETIQUETA_REFERENCIA, indexar, palabraDistintiva, parecidos, yaVisto } from "../scraping/cruces";

/**
 * De qué plataforma es el catálogo: Dropi del país (migración 0108) o Droplatam, Dropi México con otra marca y otra cuenta (migración 1234, 27 dic 2026: tablas
 * propias, para que sus ids de producto no pisen los de Dropi México).
 */
export type PlataformaDropi = "dropi" | "droplatam";

const TABLAS: Record<PlataformaDropi, { productos: string; busquedas: string; historial: string; alertas: string; nombre: string }> = {
  dropi: { productos: "competencia_productos", busquedas: "competencia_busquedas", historial: "competencia_historial", alertas: "competencia_alertas", nombre: "Dropi" },
  droplatam: { productos: "droplatam_competencia_productos", busquedas: "droplatam_competencia_busquedas", historial: "droplatam_competencia_historial", alertas: "droplatam_competencia_alertas", nombre: "Droplatam" },
};

export interface LecturaCompetencia {
  pais: string;
  inicio: string;
  duracionMs: number;
  paginas: number[];
  productos: unknown[];
}

interface FilaGuardada {
  id: string;
  dropi_producto_id: number;
  proveedor_dropi_id: number;
  proveedor_nombre: string;
  nombre: string;
  foto_url: string | null;
  foto_huella: string | null;
  precio: string | null;
  stock: number | null;
  es_nuestro: boolean;
  estado: "activo" | "desaparecido";
  igual_a: string | null;
  igual_parecido: string | null;
  igual_metodo: string | null;
  pais_id: string;
  sku: string | null;
}

function revisar<T>(r: { data: T; error: { message: string } | null }, que: string): T {
  if (r.error) throw new Error(`${que}: ${r.error.message}`);
  return r.data;
}

async function enTrozos<T>(filas: T[], n: number, f: (trozo: T[]) => Promise<void>) {
  for (let i = 0; i < filas.length; i += n) await f(filas.slice(i, i + n));
}

async function todas(supabase: SupabaseClient, paisId: string, tabla: string): Promise<FilaGuardada[]> {
  const filas: FilaGuardada[] = [];
  for (let desde = 0; ; desde += 1000) {
    const data = revisar(
      await supabase
        .from(tabla)
        .select("id, dropi_producto_id, proveedor_dropi_id, proveedor_nombre, nombre, foto_url, foto_huella, precio, stock, es_nuestro, estado, igual_a, igual_parecido, igual_metodo, pais_id, sku")
        .eq("pais_id", paisId)
        .order("id")
        .range(desde, desde + 999),
      "Productos guardados",
    ) as FilaGuardada[];
    filas.push(...data);
    if (data.length < 1000) break;
  }
  return filas;
}

export async function guardarCompetencia(
  supabase: SupabaseClient,
  l: LecturaCompetencia,
  calcularHuellas: (filtro: string, tabla: string, columna: string) => Promise<number>,
  plataforma: PlataformaDropi = "dropi",
) {
  const T = TABLAS[plataforma];
  const t0 = Date.now();
  const codigo = /^[a-z]{2}$/.test(l.pais) ? l.pais.toUpperCase() : "PA";
  const pais = revisar(await supabase.from("paises").select("id, nombre").eq("codigo", codigo).maybeSingle(), "País");
  if (!pais) throw new Error(`El país ${codigo} no está en Configuración › Países.`);
  const { count: previas } = await supabase.from(T.busquedas).select("id", { count: "exact", head: true }).eq("pais_id", pais.id).eq("estado", "lista");
  const primera = !previas;
  const busqueda = revisar(await supabase.from(T.busquedas).insert({ pais_id: pais.id, inicio: l.inicio, estado: "corriendo" }).select("id").single(), "Crear búsqueda") as { id: string };

  try {
    // 1. Lo guardado, lo leído y la comparación (precio, stock, nuevos, desaparecidos).
    const antes = await todas(supabase, pais.id, T.productos);
    // Con el país, para reconocer a nuestro proveedor aunque no se llame ECOMFIVE (en Costa Rica es «Alcides»).
    const vistos = l.productos.map((o) => normalizarCompetencia(o, codigo)).filter((v): v is VistoCompetencia => v !== null);
    const unicos = new Map(vistos.map((v) => [v.dropiId, v]));
    const guardados: ProductoGuardado[] = antes.map((g) => ({
      id: g.id,
      dropiId: Number(g.dropi_producto_id),
      nombre: g.nombre,
      privado: false,
      precio: g.precio === null ? null : Number(g.precio),
      stock: g.stock,
      estado: g.estado,
    }));
    const r = comparar(guardados, [...unicos.values()].map((v) => ({ ...v, privado: false })));
    const ahora = new Date().toISOString();

    // Fotos, videos y descripción (migración 0129): solo si la base ya tiene esas columnas.
    const conFotos = !(await supabase.from(T.productos).select("fotos").limit(1)).error;
    // 2. Todo lo visto queda activo con su último precio y stock.
    const idPorDropi = new Map(antes.map((g) => [Number(g.dropi_producto_id), g.id]));
    await enTrozos([...unicos.values()], 500, async (trozo) => {
      const data = revisar(
        await supabase
          .from(T.productos)
          .upsert(
            trozo.map((v) => ({
              pais_id: pais.id,
              dropi_producto_id: v.dropiId,
              proveedor_dropi_id: v.proveedorId,
              proveedor_nombre: v.proveedorNombre,
              sku: v.sku,
              nombre: v.nombre,
              foto_url: v.foto,
              precio: v.precio,
              precio_sugerido: v.precioSugerido,
              stock: v.stock,
              categoria: v.categoria,
              creado_en_dropi: v.creadoEnDropi,
              es_nuestro: v.esNuestro,
              estado: "activo",
              ultima_vez: ahora,
              ...(conFotos ? { fotos: v.fotos ?? null, videos: v.videos ?? null, descripcion_largo: v.descripcionLargo ?? null } : {}),
            })),
            { onConflict: "pais_id,dropi_producto_id" },
          )
          .select("id, dropi_producto_id"),
        "Guardar productos",
      ) as { id: string; dropi_producto_id: number }[];
      for (const f of data) idPorDropi.set(Number(f.dropi_producto_id), f.id);
    });
    const desaparecidos = r.desaparecidos.map((d) => d.id);
    await enTrozos(desaparecidos, 300, async (trozo) => {
      revisar(await supabase.from(T.productos).update({ estado: "desaparecido" }).in("id", trozo), "Desaparecidos");
    });

    // 3. Historial: cada cambio (sin los de «privatizado»/«publicado», que en la competencia no aplican).
    const historial: (Evento & { producto_id: string; busqueda_id: string; fecha: string })[] = [];
    const fila = (id: string, e: Evento) => ({ ...e, producto_id: id, busqueda_id: busqueda.id, fecha: ahora });
    for (const n of r.nuevos) {
      const id = idPorDropi.get(n.dropiId);
      if (!id) continue;
      historial.push(fila(id, { evento: "primera_vez", precio: n.precio, stock: n.stock, precio_antes: null, stock_antes: null, detalle: null }));
    }
    const cambios = r.vistos.map((c) => ({ id: c.id, eventos: c.eventos.filter((e) => e.evento === "precio" || e.evento === "stock" || e.evento === "reaparecio") }));
    for (const c of cambios) for (const e of c.eventos) historial.push(fila(c.id, e));
    for (const d of r.desaparecidos) historial.push(fila(d.id, { ...d.evento, detalle: "Dejó de aparecer en el catálogo" }));
    await enTrozos(historial, 500, async (trozo) => {
      revisar(await supabase.from(T.historial).insert(trozo), "Historial");
    });

    // 4. Huellas de las fotos nuevas y emparejamiento con los nuestros (por nombre o por foto).
    const huellas = await calcularHuellas(pais.id, T.productos, "pais_id");
    const actuales = await todas(supabase, pais.id, T.productos);
    const nuestros = actuales.filter((p) => p.es_nuestro && p.estado === "activo");
    const indice = indexar(nuestros.map((p) => ({ tipo: "producto" as const, id: p.id, nombre: p.nombre, huella: p.foto_huella, detalle: "" })));
    const cambiosIgual: FilaGuardada[] = [];
    for (const p of actuales) {
      if (p.es_nuestro) continue;
      const v = yaVisto(p.nombre, p.foto_huella, indice);
      const igual = v ? { igual_a: v.id, igual_parecido: String(Math.round(v.parecido * 100)), igual_metodo: v.porFoto ? "foto" : "nombre" } : { igual_a: null, igual_parecido: null, igual_metodo: null };
      if (p.igual_a !== igual.igual_a || (p.igual_metodo ?? null) !== igual.igual_metodo) {
        Object.assign(p, igual);
        cambiosIgual.push(p);
      }
    }
    await enTrozos(cambiosIgual, 500, async (trozo) => {
      revisar(
        await supabase.from(T.productos).upsert(
          trozo.map((p) => ({
            id: p.id,
            pais_id: p.pais_id,
            dropi_producto_id: p.dropi_producto_id,
            proveedor_dropi_id: p.proveedor_dropi_id,
            proveedor_nombre: p.proveedor_nombre,
            nombre: p.nombre,
            igual_a: p.igual_a,
            igual_parecido: p.igual_parecido === null ? null : Number(p.igual_parecido),
            igual_metodo: p.igual_metodo,
          })),
          { onConflict: "id" },
        ),
        "Emparejar",
      );
    });

    // 5. Alertas (no en la primera búsqueda del país).
    let alertas = 0;
    if (!primera) {
      // Las alertas que comparan con lo nuestro (bajó el precio, vende más barato, bajó el stock) solo si es el mismo producto (`certezaIgual`, 7 nov 2026).
      const porIdActual = new Map(actuales.map((p) => [p.id, p]));
      // Lo que ya revisó la IA manda (migración 0246; sin ella, nada).
      const { data: verificaciones } = await supabase.from("competencia_verificaciones").select("producto_id, nuestro_id, veredicto").eq("plataforma", plataforma);
      const veredicto = new Map((verificaciones ?? []).map((v) => [`${v.producto_id}|${v.nuestro_id}`, v.veredicto as string]));
      const exacto = (p: { id: string; nombre: string; foto_huella: string | null; igual_a: string | null; igual_metodo: string | null }) => {
        const n = p.igual_a ? porIdActual.get(p.igual_a) : undefined;
        const v = p.igual_a ? veredicto.get(`${p.id}|${p.igual_a}`) : undefined;
        if (v) return v === "mismo" ? p.igual_a : null;
        return n && certezaIgual({ nombre: n.nombre, huella: n.foto_huella }, { nombre: p.nombre, huella: p.foto_huella }, p.igual_metodo) === "exacto" ? p.igual_a : null;
      };
      const productos = new Map<string, ProductoAlerta>(
        actuales.map((p) => [p.id, { id: p.id, nombre: p.nombre, proveedorNombre: p.proveedor_nombre, esNuestro: p.es_nuestro, precio: p.precio === null ? null : Number(p.precio), stock: p.stock, igualA: exacto(p) }]),
      );
      const provAntes = new Set(antes.map((g) => Number(g.proveedor_dropi_id)));
      const provNuevos = new Map<number, { nombre: string; productos: number }>();
      for (const v of unicos.values()) {
        if (provAntes.has(v.proveedorId)) continue;
        const x = provNuevos.get(v.proveedorId) ?? { nombre: v.proveedorNombre, productos: 0 };
        x.productos++;
        provNuevos.set(v.proveedorId, x);
      }
      // Lo nuevo de los competidores vigilados (3 nov 2026, Oferfly en México), con lo nuestro a lo que se parece: contra todo lo
      // nuestro (Producto, Compras, publicaciones y tests), no solo lo que vendemos en este país.
      // Los competidores vigilados (Oferfly en México) se vigilan en Dropi; en Droplatam no se repite la alerta.
      const nuevosV = plataforma === "dropi" ? r.nuevos.filter((n) => vigiladoDe(codigo, unicos.get(n.dropiId)?.proveedorId ?? 0)) : [];
      const nuevosVigilados: NuevoVigilado[] = [];
      if (nuevosV.length) {
        const referencias = await cargarReferencias(supabase);
        const huellaPorId = new Map(actuales.map((p) => [p.id, p.foto_huella]));
        for (const n of nuevosV) {
          const v = unicos.get(n.dropiId)!;
          const id = idPorDropi.get(n.dropiId);
          if (!id) continue;
          const huella = huellaPorId.get(id) ?? null;
          const igual = yaVisto(v.nombre, huella, referencias);
          const parecido = igual ? null : parecidos(v.nombre, huella, referencias, 1)[0] ?? null;
          const palabra = igual || parecido ? null : palabraDistintiva(v.nombre, referencias);
          const c = igual ?? parecido ?? palabra;
          nuevosVigilados.push({
            productoId: id,
            vigilado: vigiladoDe(codigo, v.proveedorId)!,
            nombre: v.nombre,
            precio: v.precio,
            stock: v.stock,
            parecidoA: c ? { nombre: c.nombre, donde: ETIQUETA_REFERENCIA[c.tipo], como: igual ? "igual" : parecido ? "parecido" : "palabra", palabras: palabra?.palabras } : null,
          });
        }
      }
      const lista = armarAlertas({
        productos,
        cambios,
        desaparecidos,
        proveedoresNuevos: [...provNuevos.values()],
        nuevosVigilados,
        // Los textos de las alertas en la moneda del catálogo (Costa Rica en colones).
        moneda: monedaDePais(codigo),
      });
      await enTrozos(lista, 500, async (trozo) => {
        revisar(
          await supabase.from(T.alertas).insert(
            trozo.map((a) => ({ pais_id: pais.id, busqueda_id: busqueda.id, fecha: ahora, tipo: a.tipo, producto_id: a.productoId, nuestro_id: a.nuestroId, titulo: a.titulo, detalle: a.detalle })),
          ),
          "Alertas",
        );
      });
      alertas = lista.length;
    }

    const proveedores = new Set([...unicos.values()].map((v) => v.proveedorId)).size;
    const totalMs = l.duracionMs + (Date.now() - t0);
    const iguales = actuales.filter((p) => p.igual_a && p.estado === "activo").length;
    const detalle = `${l.paginas.length} páginas de ${T.nombre} en ${Math.round(l.duracionMs / 1000)} s; guardado en ${Math.round((Date.now() - t0) / 1000)} s. ${nuestros.length} productos nuestros, ${iguales} de la competencia iguales a uno nuestro, ${huellas} huellas de foto nuevas.${primera ? " Primera búsqueda: sin alertas." : ""}`;
    revisar(
      await supabase
        .from(T.busquedas)
        .update({ estado: "lista", fin: new Date().toISOString(), productos: unicos.size, proveedores, nuevos: r.cuentas.nuevos, cambios: historial.length, alertas, duracion_ms: totalMs, detalle })
        .eq("id", busqueda.id),
      "Cerrar búsqueda",
    );
    // El resumen «Se vende en» de Producto (migración 1100) se pone al día con lo recién leído. Nunca lanza.
    await recalcularResumenCompetencia(supabase);
    // Los proveedores referentes de Scraping que son de este país se ponen al día con esta misma lectura (29 dic 2026). Nunca lanza.
    const referentes = plataforma === "dropi" ? await sincronizarReferentes(supabase, codigo.toLowerCase()) : { actualizados: 0, fallidos: [] };
    return { pais: pais.nombre, productos: unicos.size, proveedores, nuestros: nuestros.length, iguales, nuevos: r.cuentas.nuevos, desaparecidos: desaparecidos.length, cambios: historial.length, alertas, referentes, duracionMs: totalMs, detalle };
  } catch (e) {
    await supabase.from(T.busquedas).update({ estado: "fallida", fin: new Date().toISOString(), detalle: String(e instanceof Error ? e.message : e).slice(0, 500) }).eq("id", busqueda.id);
    throw e;
  }
}
