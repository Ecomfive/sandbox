// Pone al día los proveedores referentes (Scraping de proveedores) con lo que ya leyó Competencia, sin volver a leer Dropi (29 dic 2026, pedido de Hernán).
// Lo llaman `guardarCompetencia` al terminar cada lectura del catálogo de un país (así se actualizan solos) y «Agregar proveedor» / «Seguir» (el nuevo sale
// lleno al momento). La cuenta es de `referentes.ts`. Deja una búsqueda por proveedor en `scraping_busquedas`, con la fecha de la lectura; la que estaba
// «pedida» se cierra con ella. No toca las cifras de la página del proveedor (órdenes, dropshippers): el catálogo no las trae.

import type { SupabaseClient } from "@supabase/supabase-js";
import { traerTodasLasFilas } from "@/lib/supabase/paginar";
import { DIAS_HISTORIAL, lecturasPorCopiar, planReferente, tieneCatalogo, vinculosPrivados, type EventoCatalogo, type GuardadoReferente, type ProductoCatalogo } from "./referentes";

export interface ResultadoReferentes {
  /** Cuántos proveedores quedaron al día con una lectura nueva. */
  actualizados: number;
  /** Los que no se pudieron actualizar, con por qué. */
  fallidos: { nombre: string; motivo: string }[];
}

interface Proveedor {
  id: string;
  nombre: string;
  dropi_id: number;
}

const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));
const mensaje = (e: unknown) => String((e as { message?: string } | null)?.message ?? e).slice(0, 300);

function revisar<T>(r: { data: T; error: { message: string } | null }, que: string): T {
  if (r.error) throw new Error(`${que}: ${r.error.message}`);
  return r.data;
}
async function enTrozos<T>(filas: T[], n: number, f: (trozo: T[]) => Promise<void>) {
  for (let i = 0; i < filas.length; i += n) await f(filas.slice(i, i + n));
}
/** De a 100 ids por consulta (más no caben en la dirección) y 4 a la vez. */
async function porIds<T>(ids: string[], traer: (trozo: string[]) => Promise<T[]>): Promise<T[]> {
  const trozos: string[][] = [];
  for (let i = 0; i < ids.length; i += 100) trozos.push(ids.slice(i, i + 100));
  const filas: T[] = [];
  for (let i = 0; i < trozos.length; i += 4) for (const r of await Promise.all(trozos.slice(i, i + 4).map(traer))) filas.push(...r);
  return filas;
}

/** Los referentes activos de un país (o solo `soloId`). Nunca lanza: si algo falla, la lectura de la competencia ya quedó guardada y aquí se dice qué pasó. */
export async function sincronizarReferentes(supabase: SupabaseClient, pais: string, soloId?: string): Promise<ResultadoReferentes> {
  const res: ResultadoReferentes = { actualizados: 0, fallidos: [] };
  if (!tieneCatalogo(pais)) return res;
  try {
    let consulta = supabase.from("scraping_proveedores").select("id, nombre, dropi_id").eq("activo", true).eq("pais", pais).not("dropi_id", "is", null);
    if (soloId) consulta = consulta.eq("id", soloId);
    const proveedores = (revisar(await consulta, "Proveedores referentes") ?? []) as Proveedor[];
    if (!proveedores.length) return res;
    const { data: p } = await supabase.from("paises").select("id").eq("codigo", pais.toUpperCase()).maybeSingle();
    if (!p) return res;
    const paisId = p.id as string;
    // Las del último mes y la anterior a ellas (dice si la baja de stock de la primera cabe entera en los 30 días).
    const desde = new Date(Date.now() - 2 * DIAS_HISTORIAL * 86_400_000).toISOString();
    const lecturas = revisar(
      await supabase.from("competencia_busquedas").select("id, inicio").eq("pais_id", paisId).eq("estado", "lista").gte("inicio", desde).order("inicio", { ascending: false }).limit(1000),
      "Lecturas del catálogo",
    ) as { id: string; inicio: string }[];
    if (!lecturas.length) return res;
    // De a 3 proveedores a la vez.
    for (let i = 0; i < proveedores.length; i += 3) {
      await Promise.all(
        proveedores.slice(i, i + 3).map(async (prov) => {
          try {
            if (await sincronizarUno(supabase, prov, paisId, lecturas)) res.actualizados++;
          } catch (e) {
            res.fallidos.push({ nombre: prov.nombre, motivo: mensaje(e) });
          }
        }),
      );
    }
  } catch (e) {
    res.fallidos.push({ nombre: "Todos", motivo: mensaje(e) });
  }
  if (res.fallidos.length) console.error("Proveedores referentes sin actualizar", res.fallidos);
  return res;
}

async function sincronizarUno(supabase: SupabaseClient, prov: Proveedor, paisId: string, lecturas: { id: string; inicio: string }[]): Promise<boolean> {
  const ahora = new Date().toISOString();
  const ultima = revisar(
    await supabase.from("scraping_busquedas").select("inicio").eq("proveedor_id", prov.id).eq("estado", "lista").order("inicio", { ascending: false }).limit(1).maybeSingle(),
    "Última búsqueda",
  ) as { inicio: string } | null;
  const porCopiar = lecturasPorCopiar(lecturas, ultima?.inicio ?? null, ahora);
  if (!porCopiar.length) return false;
  const lectura = porCopiar[porCopiar.length - 1];

  // La búsqueda: la que se había pedido o una nueva, con la fecha de la lectura del catálogo.
  const pedida = revisar(
    await supabase.from("scraping_busquedas").select("id").eq("proveedor_id", prov.id).in("estado", ["pendiente", "corriendo"]).order("inicio", { ascending: false }).limit(1).maybeSingle(),
    "Búsqueda pedida",
  ) as { id: string } | null;
  const busquedaId = pedida
    ? pedida.id
    : (revisar(await supabase.from("scraping_busquedas").insert({ proveedor_id: prov.id, inicio: lectura.inicio, estado: "corriendo" }).select("id").single(), "Crear búsqueda") as { id: string }).id;

  try {
    const [guardadas, catalogo] = await Promise.all([
      traerTodasLasFilas<{ id: string; dropi_producto_id: number; nombre: string; privado: boolean; precio: string | null; stock: number | null; estado: "activo" | "desaparecido"; foto_huella: string | null; vinculado_a: string | null; vinculo_seguro: boolean }>((a, b) =>
        supabase.from("scraping_productos").select("id, dropi_producto_id, nombre, privado, precio, stock, estado, foto_huella, vinculado_a, vinculo_seguro").eq("proveedor_id", prov.id).order("id").range(a, b),
      ),
      traerTodasLasFilas<{
        id: string;
        dropi_producto_id: number;
        sku: string | null;
        nombre: string;
        foto_url: string | null;
        foto_huella: string | null;
        precio: string | null;
        precio_sugerido: string | null;
        stock: number | null;
        categoria: string | null;
        creado_en_dropi: string | null;
        estado: "activo" | "desaparecido";
        primera_vez: string;
        ultima_vez: string;
      }>((a, b) =>
        supabase
          .from("competencia_productos")
          .select("id, dropi_producto_id, sku, nombre, foto_url, foto_huella, precio, precio_sugerido, stock, categoria, creado_en_dropi, estado, primera_vez, ultima_vez")
          .eq("pais_id", paisId)
          .eq("proveedor_dropi_id", prov.dropi_id)
          .order("id")
          .range(a, b),
      ),
    ]);
    const dropiDe = new Map(catalogo.map((c) => [c.id, Number(c.dropi_producto_id)]));
    // El historial se guarda un rato después de empezar la lectura: desde que empezó la primera por copiar no falta nada.
    const eventos = await porIds([...dropiDe.keys()], (ids) =>
      traerTodasLasFilas<{ producto_id: string; busqueda_id: string | null; fecha: string; evento: string; precio: string | null; stock: number | null; precio_antes: string | null; stock_antes: number | null }>((a, b) =>
        supabase.from("competencia_historial").select("producto_id, busqueda_id, fecha, evento, precio, stock, precio_antes, stock_antes").in("producto_id", ids).gte("fecha", porCopiar[0].inicio).order("fecha").order("id").range(a, b),
      ),
    );
    const guardados: GuardadoReferente[] = guardadas.map((g) => ({
      id: g.id,
      dropiId: Number(g.dropi_producto_id),
      nombre: g.nombre,
      privado: g.privado,
      precio: num(g.precio),
      stock: g.stock,
      estado: g.estado,
      huella: g.foto_huella,
      vinculadoA: g.vinculado_a,
      vinculoSeguro: g.vinculo_seguro,
    }));
    const plan = planReferente({
      proveedor: prov.nombre,
      guardados,
      catalogo: catalogo.map(
        (c): ProductoCatalogo => ({
          dropiId: Number(c.dropi_producto_id),
          sku: c.sku,
          nombre: c.nombre,
          foto: c.foto_url,
          precio: num(c.precio),
          precioSugerido: num(c.precio_sugerido),
          stock: c.stock,
          categoria: c.categoria,
          creadoEnDropi: c.creado_en_dropi,
          huella: c.foto_huella,
          estado: c.estado,
          primeraVez: c.primera_vez,
          ultimaVez: c.ultima_vez,
        }),
      ),
      eventos: eventos.map(
        (e): EventoCatalogo => ({ dropiId: dropiDe.get(e.producto_id)!, lecturaId: e.busqueda_id, fecha: e.fecha, evento: e.evento, precio: num(e.precio), stock: e.stock, precioAntes: num(e.precio_antes), stockAntes: e.stock_antes }),
      ),
      lecturas: porCopiar,
      ahora,
    });
    if (!plan) throw new Error("No sale ningún producto suyo en el catálogo de Dropi de su país: revisa que el enlace sea el correcto o si dejó de publicar.");

    // Los productos: los que siguen, con su último precio y stock; los nuevos, además, con la fecha en que aparecieron.
    const huellaDe = new Map(guardados.map((g) => [g.dropiId, g.huella]));
    const idDe = new Map(guardados.map((g) => [g.dropiId, g.id]));
    const fila = (c: ProductoCatalogo & { privado: boolean }) => ({
      proveedor_id: prov.id,
      dropi_producto_id: c.dropiId,
      sku: c.sku,
      nombre: c.nombre,
      foto_url: c.foto,
      foto_huella: c.huella ?? huellaDe.get(c.dropiId) ?? null,
      privado: c.privado,
      precio: c.precio,
      precio_sugerido: c.precioSugerido,
      stock: c.stock,
      categoria: c.categoria,
      creado_en_dropi: c.creadoEnDropi,
      estado: "activo",
      motivo_desaparicion: null,
      ultima_vez: c.ultimaVez,
    });
    const guardar = (filas: ReturnType<typeof fila>[]) =>
      enTrozos(filas, 500, async (trozo) => {
        const data = revisar(await supabase.from("scraping_productos").upsert(trozo, { onConflict: "proveedor_id,dropi_producto_id" }).select("id, dropi_producto_id"), "Guardar productos") as { id: string; dropi_producto_id: number }[];
        for (const f of data) idDe.set(Number(f.dropi_producto_id), f.id);
      });
    await guardar(plan.siguen.map(fila));
    await guardar(plan.nuevos.map((c) => ({ ...fila(c), primera_vez: c.primeraVez })));
    for (const motivo of ["agotado", "privatizado", "desconocido"] as const)
      await enTrozos(plan.desaparecidos.filter((d) => d.motivo === motivo).map((d) => d.id), 100, async (trozo) => {
        revisar(await supabase.from("scraping_productos").update({ estado: "desaparecido", motivo_desaparicion: motivo }).in("id", trozo), "Desaparecidos");
      });

    // El historial, sin repetir lo que haya dejado un intento anterior que se cortó.
    const clave = (productoId: string, evento: string, fecha: string) => `${productoId}|${evento}|${Date.parse(fecha)}`;
    const conHistorial = [...new Set(plan.historial.map((h) => idDe.get(h.dropiId)).filter((x): x is string => !!x))];
    const yaEstan = new Set(
      (
        await porIds(conHistorial, (ids) =>
          traerTodasLasFilas<{ producto_id: string; evento: string; fecha: string }>((a, b) =>
            supabase.from("scraping_producto_historial").select("producto_id, evento, fecha").in("producto_id", ids).gte("fecha", porCopiar[0].inicio).order("fecha").order("id").range(a, b),
          ),
        )
      ).map((h) => clave(h.producto_id, h.evento, h.fecha)),
    );
    const historial = plan.historial.flatMap(({ dropiId, deLaUltima, ...e }) => {
      const id = idDe.get(dropiId);
      return !id || yaEstan.has(clave(id, e.evento, e.fecha)) ? [] : [{ ...e, producto_id: id, busqueda_id: deLaUltima ? busquedaId : null }];
    });
    await enTrozos(historial, 500, async (trozo) => {
      revisar(await supabase.from("scraping_producto_historial").insert(trozo), "Historial");
    });

    // Los privados, con su producto con foto por el nombre.
    const antes = new Map(guardados.map((g) => [g.id, g]));
    const vinculos = vinculosPrivados([...plan.siguen, ...plan.nuevos].map((c) => ({ id: idDe.get(c.dropiId)!, nombre: c.nombre, privado: c.privado })), antes, prov.nombre);
    for (const v of vinculos) revisar(await supabase.from("scraping_productos").update({ vinculado_a: v.vinculadoA, vinculo_parecido: v.parecido, vinculo_seguro: v.seguro }).eq("id", v.id), "Vincular privado");

    revisar(
      await supabase
        .from("scraping_busquedas")
        .update({
          estado: "lista",
          inicio: lectura.inicio,
          fin: new Date().toISOString(),
          productos_vistos: plan.cuentas.vistos,
          nuevos: plan.cuentas.nuevos,
          desaparecidos: plan.cuentas.desaparecidos,
          cambios_precio: plan.cuentas.cambiosPrecio,
          cambios_stock: plan.cuentas.cambiosStock,
          privados: plan.cuentas.privados,
          detalle: `Con la lectura de Competencia (todo el catálogo de Dropi). ${porCopiar.length} ${porCopiar.length === 1 ? "lectura" : "lecturas"} y ${historial.length} cambios anotados.`,
        })
        .eq("id", busquedaId),
      "Cerrar búsqueda",
    );
    return true;
  } catch (e) {
    await supabase.from("scraping_busquedas").update({ estado: "fallida", inicio: lectura.inicio, fin: new Date().toISOString(), detalle: mensaje(e) }).eq("id", busquedaId);
    throw e;
  }
}
