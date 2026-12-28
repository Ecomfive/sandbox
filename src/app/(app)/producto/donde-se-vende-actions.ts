"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { registrarAuditoria } from "@/lib/auditoria";
import { unidadesBajadas, type CambioStock } from "@/lib/competencia/analisis";
import { certezaIgual } from "@/lib/competencia/certeza";
import { enlaceCompetencia } from "@/lib/competencia/enlace-competencia";
import { coincideClave, leerClaves, PAISES_VENTA, patronBusqueda, proponer, type Plataforma, type Propuesta } from "@/lib/competencia/donde-se-vende";
import { recalcularResumenCompetencia } from "@/lib/competencia/resumen-productos";
import { puedeVerPais } from "@/lib/paises-permitidos";
import { exigirAcceso } from "@/lib/seguridad/exigir-acceso";
import { traerTodasConError } from "@/lib/supabase/paginar";
import { createServiceClient } from "@/lib/supabase/server";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Las plataformas con catálogo leído y sus tablas. */
const TABLAS: Partial<Record<Plataforma, { productos: string; historial: string; /** Los IDs que arman el enlace al producto o a su proveedor. */ ids: string }>> = {
  dropi: { productos: "competencia_productos", historial: "competencia_historial", ids: "dropi_producto_id, proveedor_dropi_id" },
  drop: { productos: "drop_competencia_productos", historial: "drop_competencia_historial", ids: "drop_producto_id" },
  effi: { productos: "effi_competencia_productos", historial: "effi_competencia_historial", ids: "proveedor_effi_id" },
  dunamixfy: { productos: "dunamixfy_competencia_productos", historial: "dunamixfy_competencia_historial", ids: "dunamixfy_producto_id" },
  // Droplatam (1234, 27 dic 2026): su catálogo con la cuenta de proveedor de allá, aparte del de Dropi México.
  droplatam: { productos: "droplatam_competencia_productos", historial: "droplatam_competencia_historial", ids: "dropi_producto_id, proveedor_dropi_id" },
};

export interface ProductoEnVenta {
  id: string;
  plataforma: Plataforma;
  proveedor: string;
  nombre: string;
  foto: string | null;
  precio: number | null;
  stock: number | null;
  vendido7: number;
  vendido30: number;
  /** Es el mismo producto (por nombre, por foto o porque alguien lo confirmó); si no, es parecido. */
  mismo: boolean;
  /** Adónde lleva el clic (22 dic 2026): el producto en Drop; en Dropi, Effi y Dunamixfy, la página de su proveedor. `null` si no hay a dónde. */
  url: string | null;
  /** `url` lleva al producto mismo (y no a la página de su proveedor). */
  alProducto: boolean;
}

export interface PaisEnVenta {
  codigo: string;
  nombre: string;
  moneda: string;
  /** `leido` es la fecha de la última lectura de su catálogo; null = no se ha leído. */
  plataformas: { plataforma: Plataforma; leido: string | null; mismos: number; parecidos: number }[];
  items: ProductoEnVenta[];
  propios: number;
  propuesta: Propuesta;
  decision: "pedir" | "no_pedir" | null;
  cantidad: number | null;
  anunciantes: string;
  anunciantesFecha: string | null;
}

export interface DondeSeVendeDatos {
  palabrasClave: string;
  /** Lo que se busca en la biblioteca de anuncios. */
  busqueda: string;
  /** Falta la migración 1037: se ve la competencia, pero no se puede guardar. */
  faltaMigracion: boolean;
  paises: PaisEnVenta[];
}

interface Fila {
  id: string;
  pais_id: string;
  proveedor_nombre: string | null;
  nombre: string;
  foto_url: string | null;
  foto_huella: string | null;
  precio: string | number | null;
  stock: number | null;
  es_nuestro: boolean;
  dropi_producto_id?: number | null;
  proveedor_dropi_id?: number | null;
  drop_producto_id?: string | null;
  proveedor_effi_id?: number | null;
  dunamixfy_producto_id?: string | null;
}

export async function obtenerDondeSeVende(skuId: string): Promise<{ datos?: DondeSeVendeDatos; error?: string }> {
  const acceso = await exigirAcceso({ modulo: "producto" });
  if (acceso.error !== undefined) return { error: acceso.error };
  if (!UUID.test(skuId)) return { error: "Producto no válido." };
  const supabase = createServiceClient();
  const [{ data: sku }, clave, mercado, { data: paises }, { data: publicaciones }] = await Promise.all([
    supabase.from("skus_maestros").select("nombre, foto_huella").eq("id", skuId).maybeSingle(),
    supabase.from("skus_maestros").select("palabras_clave").eq("id", skuId).maybeSingle(),
    supabase.from("producto_mercado").select("pais_id, anunciantes, anunciantes_fecha, decision, cantidad").eq("sku_maestro_id", skuId),
    supabase.from("paises").select("id, codigo"),
    supabase.from("dropi_publicaciones").select("nombre").eq("sku_maestro_id", skuId),
  ]);
  if (!sku) return { error: "El producto ya no existe." };
  const faltaMigracion = !!clave.error || !!mercado.error;
  const palabrasClave = ((clave.data as { palabras_clave?: string | null } | null)?.palabras_clave ?? "").trim();

  const permitidos = acceso.usuario.paisesPermitidos;
  const visibles = PAISES_VENTA.flatMap((p) => {
    const fila = (paises ?? []).find((x) => x.codigo === p.codigo);
    return fila && (permitidos === null || puedeVerPais(permitidos, p.codigo)) ? [{ ...p, id: fila.id as string }] : [];
  });
  const idsPais = visibles.map((p) => p.id);

  const nombres = [...new Set([sku.nombre as string, ...(publicaciones ?? []).map((p) => String(p.nombre ?? "")).filter(Boolean)])];
  const huella = (sku.foto_huella as string | null) ?? null;
  const claves = leerClaves(palabrasClave);
  // Se piden a la base solo los candidatos: por la palabra clave, por las palabras de sus nombres y por la misma foto.
  const patrones = [...new Set([...claves.claves, ...nombres.flatMap((n) => leerClaves(n.replace(/-/g, " ")).claves)].map(patronBusqueda))].slice(0, 12);

  const porPlataforma = await Promise.all(
    (Object.entries(TABLAS) as [Plataforma, NonNullable<(typeof TABLAS)[Plataforma]>][]).map(async ([plataforma, tabla]) => {
      const columnas = `id, pais_id, proveedor_nombre, nombre, foto_url, foto_huella, precio, stock, es_nuestro, ${tabla.ids}`;
      const pedir = (columna: "nombre" | "foto_huella", valor: string) =>
        traerTodasConError<Fila>((a, b) => {
          const q = supabase.from(tabla.productos).select<string, Fila>(columnas).eq("estado", "activo").in("pais_id", idsPais);
          return (columna === "nombre" ? q.ilike(columna, valor) : q.eq(columna, valor)).order("id").range(a, b);
        });
      const [respuestas, lecturas] = await Promise.all([
        Promise.all([...patrones.map((p) => pedir("nombre", p)), ...(huella ? [pedir("foto_huella", huella)] : [])]),
        Promise.all(visibles.map((p) => supabase.from(tabla.productos).select("ultima_vez").eq("pais_id", p.id).order("ultima_vez", { ascending: false }).limit(1))),
      ]);
      const candidatos = [...new Map(respuestas.flatMap((r) => r.data ?? []).map((f) => [f.id, f])).values()];
      const filas = candidatos.flatMap((f) => {
        const porNombre = nombres.some((n) => certezaIgual({ nombre: n, huella }, { nombre: f.nombre, huella: f.foto_huella }, "nombre") === "exacto");
        return porNombre || coincideClave(f.nombre, claves) ? [{ ...f, mismo: porNombre }] : [];
      });
      const leidas = new Map(visibles.map((p, i) => [p.id, (lecturas[i].data?.[0]?.ultima_vez as string | undefined) ?? null]));
      return { plataforma, tabla, filas, leidas };
    }),
  );

  // Los veredictos a mano de la ficha («Es el mismo» / «No es el mismo») y las bajadas de stock de 31 días.
  const desde = new Date(Date.now() - 31 * 86_400_000).toISOString();
  const enVenta = await Promise.all(
    porPlataforma.map(async ({ plataforma, tabla, filas, leidas }) => {
      const ids = filas.filter((f) => !f.es_nuestro).map((f) => f.id);
      // El veredicto se guarda con el producto y, en Dropi, también con nuestras publicaciones (los de antes del 1 dic solo con ellas).
      const nuestros = [skuId, ...filas.filter((f) => f.es_nuestro).map((f) => f.id)].slice(0, 30);
      const cambios = new Map<string, CambioStock[]>();
      const veredictos = new Map<string, string>();
      for (let i = 0; i < ids.length; i += 100) {
        const tanda = ids.slice(i, i + 100);
        const [{ data: hist }, { data: verif }] = await Promise.all([
          supabase.from(tabla.historial).select("producto_id, fecha, stock, stock_antes").in("producto_id", tanda).eq("evento", "stock").gte("fecha", desde),
          supabase.from("competencia_verificaciones").select("producto_id, veredicto").eq("plataforma", plataforma).in("nuestro_id", nuestros).in("producto_id", tanda),
        ]);
        for (const h of hist ?? []) {
          if (h.stock === null || h.stock_antes === null) continue;
          cambios.set(h.producto_id, [...(cambios.get(h.producto_id) ?? []), { fecha: h.fecha, stock: h.stock, stockAntes: h.stock_antes }]);
        }
        for (const v of verif ?? []) veredictos.set(v.producto_id as string, v.veredicto as string);
      }
      return {
        plataforma,
        leidas,
        items: filas.map((f) => {
          const c = cambios.get(f.id) ?? [];
          const veredicto = veredictos.get(f.id);
          const enlace = enlaceCompetencia({
            plataforma,
            pais: visibles.find((p) => p.id === f.pais_id)?.codigo ?? "",
            proveedor: f.proveedor_nombre ?? "",
            productoId: plataforma === "drop" ? f.drop_producto_id : plataforma === "dunamixfy" ? f.dunamixfy_producto_id : null,
            proveedorId: plataforma === "dropi" ? f.proveedor_dropi_id : plataforma === "effi" ? f.proveedor_effi_id : null,
          });
          return {
            paisId: f.pais_id,
            propio: f.es_nuestro,
            item: {
              id: f.id,
              plataforma,
              proveedor: f.proveedor_nombre ?? "—",
              nombre: f.nombre,
              foto: f.foto_url,
              precio: f.precio === null ? null : Number(f.precio),
              stock: f.stock,
              vendido7: unidadesBajadas(c, 7),
              vendido30: unidadesBajadas(c, 30),
              mismo: veredicto === "mismo" || (f.mismo && veredicto !== "distinto" && veredicto !== "parecido"),
              url: enlace?.url ?? null,
              alProducto: enlace?.alProducto ?? false,
            } satisfies ProductoEnVenta,
          };
        }),
      };
    }),
  );

  const guardado = new Map((mercado.data ?? []).map((m) => [m.pais_id as string, m]));
  const salida: PaisEnVenta[] = visibles.map((p) => {
    const delPais = enVenta.flatMap((e) => e.items.filter((x) => x.paisId === p.id));
    const items = delPais
      .filter((x) => !x.propio)
      .map((x) => x.item)
      .sort((a, b) => Number(b.mismo) - Number(a.mismo) || b.vendido30 - a.vendido30 || (a.precio ?? 1e12) - (b.precio ?? 1e12));
    const plataformas = p.plataformas.map((plataforma) => {
      const propias = items.filter((i) => i.plataforma === plataforma);
      return {
        plataforma,
        leido: enVenta.find((e) => e.plataforma === plataforma)?.leidas.get(p.id) ?? null,
        mismos: propias.filter((i) => i.mismo).length,
        parecidos: propias.filter((i) => !i.mismo).length,
      };
    });
    const m = guardado.get(p.id);
    return {
      codigo: p.codigo,
      nombre: p.nombre,
      moneda: p.moneda,
      plataformas,
      items,
      propios: delPais.filter((x) => x.propio).length,
      propuesta: proponer(plataformas.some((x) => x.leido), items.filter((i) => i.mismo).length),
      decision: m?.decision === "pedir_prueba" ? "pedir" : ((m?.decision as PaisEnVenta["decision"]) ?? null),
      cantidad: (m?.cantidad as number | null) ?? null,
      anunciantes: (m?.anunciantes as string | null) ?? "",
      anunciantesFecha: (m?.anunciantes_fecha as string | null) ?? null,
    };
  });

  return {
    datos: {
      palabrasClave,
      busqueda: (claves.claves[0] ?? leerClaves(sku.nombre as string).claves[0] ?? []).join(" "),
      faltaMigracion,
      paises: salida,
    },
  };
}

export async function guardarPalabrasClave(skuId: string, texto: string): Promise<{ error?: string }> {
  const acceso = await exigirAcceso({ modulo: "producto", escritura: true });
  if (acceso.error !== undefined) return { error: acceso.error };
  if (!UUID.test(skuId) || typeof texto !== "string" || texto.length > 200) return { error: "Datos no válidos." };
  const limpio = texto.trim();
  const supabase = createServiceClient();
  const { data, error } = await supabase.from("skus_maestros").update({ palabras_clave: limpio || null }).eq("id", skuId).select("nombre").maybeSingle();
  if (error) return { error: "No se pudo guardar (¿falta la migración 1037?)." };
  if (!data) return { error: "El producto ya no existe." };
  await registrarAuditoria({ accion: "producto_palabra_clave", entidad: "skus_maestros", entidadId: skuId, detalle: `${data.nombre}: palabra clave «${limpio || "—"}»` });
  revalidatePath("/producto");
  // Con otra palabra clave cambian los países donde se vende (migración 1100): se recalcula después de responder.
  after(() => recalcularResumenCompetencia(supabase, [skuId]));
  return {};
}

export async function guardarMercado(
  skuId: string,
  codigoPais: string,
  cambios: { anunciantes?: string; cantidad?: number | null; decision?: "pedir" | "no_pedir" | null },
): Promise<{ error?: string }> {
  const supabase = createServiceClient();
  const venta = PAISES_VENTA.find((p) => p.codigo === codigoPais);
  const { data: pais } = venta ? await supabase.from("paises").select("id").eq("codigo", venta.codigo).maybeSingle() : { data: null };
  const acceso = await exigirAcceso({ modulo: "producto", escritura: true, paisId: (pais?.id as string | undefined) ?? null });
  if (acceso.error !== undefined) return { error: acceso.error };
  if (!UUID.test(skuId) || !venta || !pais) return { error: "Datos no válidos." };

  const fila: Record<string, unknown> = {};
  const dicho: string[] = [];
  if (cambios.anunciantes !== undefined) {
    if (typeof cambios.anunciantes !== "string" || cambios.anunciantes.length > 500) return { error: "Texto demasiado largo." };
    fila.anunciantes = cambios.anunciantes.trim() || null;
    fila.anunciantes_fecha = fila.anunciantes ? new Date().toLocaleDateString("en-CA", { timeZone: "America/Panama" }) : null;
    dicho.push(`anuncian: ${fila.anunciantes ?? "—"}`);
  }
  if (cambios.cantidad !== undefined) {
    const c = cambios.cantidad;
    if (c !== null && !(Number.isInteger(c) && c >= 1 && c <= 1_000_000)) return { error: "La cantidad es un número entero." };
    fila.cantidad = c;
    dicho.push(`primer pedido: ${c ?? "—"}`);
  }
  if (cambios.decision !== undefined) {
    if (cambios.decision !== null && cambios.decision !== "pedir" && cambios.decision !== "no_pedir") return { error: "Decisión no válida." };
    fila.decision = cambios.decision;
    dicho.push(`decisión: ${cambios.decision === "no_pedir" ? "no pedir" : cambios.decision === "pedir" ? "pedir" : "sin decidir"}`);
  }
  if (!dicho.length) return {};

  const { data: sku } = await supabase.from("skus_maestros").select("nombre").eq("id", skuId).maybeSingle();
  if (!sku) return { error: "El producto ya no existe." };
  const { error } = await supabase
    .from("producto_mercado")
    .upsert({ sku_maestro_id: skuId, pais_id: pais.id, ...fila, actualizado_por: acceso.usuario.id, actualizado_en: new Date().toISOString() }, { onConflict: "sku_maestro_id,pais_id" });
  if (error) return { error: "No se pudo guardar (¿falta la migración 1042?)." };
  revalidatePath("/producto");
  await registrarAuditoria({ accion: "producto_mercado", entidad: "skus_maestros", entidadId: skuId, detalle: `${sku.nombre} · ${venta.nombre}: ${dicho.join(", ")}` });
  return {};
}
