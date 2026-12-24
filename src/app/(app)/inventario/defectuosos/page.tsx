import { EncabezadoPagina } from "@/components/ui/encabezado-pagina";
import { Pagina } from "@/components/ui/pagina";
import { requireModulo } from "@/lib/auth";
import { getPaisActual } from "@/lib/pais";
import { alcanceInventario, bloqueoDeBodega } from "@/lib/permisos/inventario";
import { createServiceClient } from "@/lib/supabase/server";
import { traerTodasLasFilas } from "@/lib/supabase/paginar";
import { cargarCodigosProductos } from "@/lib/wms/codigos-producto";
import { claveDanado, diasDesde, marcasDeDanado, type MovimientoDanado } from "@/lib/wms/defectuosos";
import { firmarPruebas, leerPruebas } from "@/lib/wms/diferencias-servidor";
import { trabajaMermas } from "@/lib/wms/perdidas-servidor";
import { obtenerOpcionesSkuMaestro } from "@/lib/wms/skus-maestros";
import type { FilaDefectuoso, FilaRetenido } from "./def-defectuosos";
import { RegistrosDefectuosos, type RegistroVista } from "./registros";
import { Retenidos } from "./retenidos";
import { TablaDefectuosos } from "./tabla-defectuosos";

export const metadata = { title: "Defectuosos" };

export const dynamic = "force-dynamic";

const trozos = <T,>(l: T[], n: number): T[][] => Array.from({ length: Math.ceil(l.length / n) }, (_, i) => l.slice(i * n, i * n + n));

/**
 * Inventario › Defectuosos (27 nov 2026, pedido de Hernán; prototipo aprobado https://claude.ai/artifact/CA1rvg4UsenLpzmVJeuLYw): lo dañado de cada bodega propia del país (la cubeta «dañado» de `wms_stock`), con el
 * día en que se marcó (la última vez que entraron unidades a dañado en el libro de movimientos), el motivo y quién. La persona a cargo del inventario lo puede transferir a otra bodega (migración 0372).
 * En Panamá (22 dic 2026, migración 1072): qué falta por enviar a Finanzas, «Pasar a Finanzas» y lo retenido.
 */
export default async function DefectuososPage() {
  const usuario = await requireModulo("inventario");
  const supabase = createServiceClient();
  const pais = await getPaisActual(supabase);
  const hoy = new Date().toLocaleDateString("en-CA", { timeZone: "America/Panama" });

  const { data: bodegasF, error: eB } = await supabase.from("wms_bodegas").select("id, nombre, codigo, tipo, activa").eq("pais_id", pais.id).eq("tipo", "propia").order("nombre");
  // Lo dañado se lista de todas las bodegas propias del país; solo se transfiere a las activas.
  const bodegas = (bodegasF ?? []) as { id: string; nombre: string; codigo: string; activa: boolean | null }[];
  const ids = bodegas.map((b) => b.id);
  const enPanama = pais.codigo === "PA";
  type FilaStock = { sku_maestro_id: string; bodega_id: string; danado: number; retenido: number; danado_registrado?: number };
  // Con «*», la página sigue abriendo aunque falte correr la 1072 (sin `danado_registrado` no se ofrece enviar nada).
  const conStock = ids.length
    ? await traerTodasLasFilas<FilaStock>((a, b) => supabase.from("wms_stock").select("*").in("bodega_id", ids).or("danado.gt.0,retenido.gt.0").order("sku_maestro_id").order("bodega_id").range(a, b)).catch(() => [])
    : [];
  const stock = conStock.filter((s) => s.danado > 0);
  const skus = [...new Set(conStock.map((s) => s.sku_maestro_id))];

  // Los productos, sus códigos y lo que dice el libro de cada uno (solo los movimientos que tocaron lo dañado).
  const maestros = new Map<string, { codigo: string; nombre: string; foto: string | null; vencimiento: boolean }>();
  const movimientos: MovimientoDanado[] = [];
  // Lo mismo para lo retenido: cuándo se retuvo, por qué y quién.
  const retenciones: MovimientoDanado[] = [];
  for (const parte of trozos(skus, 150)) {
    const [{ data: m }, movs] = await Promise.all([
      supabase.from("skus_maestros").select("id, codigo, nombre, foto_url, maneja_vencimiento").in("id", parte),
      traerTodasLasFilas<{ sku_maestro_id: string; bodega_id: string; cambios: Record<string, unknown> | null; creado_en: string; motivo: string | null; referencia: string | null; usuario_id: string | null }>((a, b) =>
        supabase.from("wms_movimientos").select("sku_maestro_id, bodega_id, cambios, creado_en, motivo, referencia, usuario_id").in("sku_maestro_id", parte).in("bodega_id", ids).or("cambios->danado.not.is.null,cambios->retenido.not.is.null").order("creado_en", { ascending: false }).range(a, b),
      ).catch(() => []),
    ]);
    for (const x of m ?? []) maestros.set(x.id as string, { codigo: x.codigo as string, nombre: x.nombre as string, foto: (x.foto_url as string | null) ?? null, vencimiento: !!x.maneja_vencimiento });
    for (const v of movs) {
      const comun = { skuId: v.sku_maestro_id, bodegaId: v.bodega_id, creadoEn: v.creado_en, motivo: v.motivo, referencia: v.referencia, usuarioId: v.usuario_id };
      if (v.cambios?.danado) movimientos.push({ ...comun, danado: Number(v.cambios.danado) });
      if (v.cambios?.retenido) retenciones.push({ ...comun, danado: Number(v.cambios.retenido) });
    }
  }
  const marcas = marcasDeDanado(movimientos);
  const marcasRetenido = marcasDeDanado(retenciones);
  // El último registro de Finanzas de cada producto con unidades todavía dañadas (en su bodega o, si se transfirieron, en otra).
  const envios = new Map<string, { fecha: string; numero: number }>();
  if (enPanama && skus.length) {
    const { data: enviados } = await supabase.from("wms_diferencias").select("numero, creado_en, sku_maestro_id, bodega_id").eq("pais_id", pais.id).gt("en_danado", 0).is("anulado_en", null).order("creado_en").limit(1000);
    for (const e of enviados ?? []) {
      const envio = { fecha: new Date(e.creado_en as string).toLocaleDateString("en-CA", { timeZone: "America/Panama" }), numero: Number(e.numero) };
      envios.set(String(e.sku_maestro_id), envio);
      if (e.bodega_id) envios.set(claveDanado(String(e.sku_maestro_id), String(e.bodega_id)), envio);
    }
  }
  const usuarios = [...new Set([...marcas.values(), ...marcasRetenido.values()].map((x) => x.usuarioId).filter((x): x is string => !!x))];
  const { data: perfiles } = usuarios.length ? await supabase.from("perfiles").select("id, nombre").in("id", usuarios) : { data: [] };
  const nombreDe = new Map(((perfiles ?? []) as { id: string; nombre: string | null }[]).map((p) => [p.id, p.nombre]));
  const codigos = await cargarCodigosProductos(supabase, skus);
  const nombreBodega = new Map(bodegas.map((b) => [b.id, b.nombre]));

  const filas: FilaDefectuoso[] = stock
    .map((s): FilaDefectuoso => {
      const m = maestros.get(s.sku_maestro_id);
      const marca = marcas.get(claveDanado(s.sku_maestro_id, s.bodega_id));
      return {
        id: claveDanado(s.sku_maestro_id, s.bodega_id),
        skuId: s.sku_maestro_id,
        sku: m?.codigo ?? "—",
        producto: m?.nombre ?? "Producto",
        foto: m?.foto ?? null,
        numero: codigos.get(s.sku_maestro_id)?.numero ?? null,
        barras: codigos.get(s.sku_maestro_id)?.barras ?? null,
        bodegaId: s.bodega_id,
        bodega: nombreBodega.get(s.bodega_id) ?? "Bodega",
        danado: Number(s.danado),
        marcadoEn: marca?.fecha ?? null,
        primeraEn: marca?.primera ?? null,
        dias: marca ? diasDesde(marca.fecha, hoy) : null,
        motivo: marca?.motivo ?? null,
        referencia: marca?.referencia ?? null,
        por: marca?.usuarioId ? (nombreDe.get(marca.usuarioId) ?? null) : null,
        conVencimiento: !!m?.vencimiento,
        porEnviar: enPanama && s.danado_registrado !== undefined ? Math.max(0, Number(s.danado) - Number(s.danado_registrado)) : null,
        enviado: Number(s.danado_registrado ?? 0) > 0 ? (envios.get(claveDanado(s.sku_maestro_id, s.bodega_id)) ?? envios.get(s.sku_maestro_id) ?? null) : null,
      };
    })
    .sort((a, b) => (b.marcadoEn ?? "").localeCompare(a.marcadoEn ?? "") || b.danado - a.danado);

  const alcance = alcanceInventario(usuario);
  const puedeTransferir = alcance === "total";
  const puedeEnviar = enPanama && alcance !== "lectura" && (puedeTransferir || trabajaMermas(usuario));
  const retenidos: FilaRetenido[] = conStock
    .filter((s) => s.retenido > 0)
    .map((s) => {
      const clave = claveDanado(s.sku_maestro_id, s.bodega_id);
      const marca = marcasRetenido.get(clave);
      const bodega = bodegas.find((b) => b.id === s.bodega_id);
      return {
        id: clave,
        skuId: s.sku_maestro_id,
        sku: maestros.get(s.sku_maestro_id)?.codigo ?? "—",
        producto: maestros.get(s.sku_maestro_id)?.nombre ?? "Producto",
        bodegaId: s.bodega_id,
        bodega: bodega?.nombre ?? "Bodega",
        retenido: Number(s.retenido),
        desde: marca ? new Date(marca.fecha).toLocaleDateString("en-CA", { timeZone: "America/Panama" }) : null,
        motivo: marca?.motivo ?? null,
        por: marca?.usuarioId ? (nombreDe.get(marca.usuarioId) ?? null) : null,
        puedeResolver: enPanama && !!bodega && !bloqueoDeBodega(alcance, { codigo: bodega.codigo, tipo: "propia", pais: pais.codigo }),
      };
    });

  // El registro de dañados y diferencias (1035). Solo lo que anota bodega: los costos y lo que decide Finanzas no se piden aquí.
  const puedeRegistrar = alcanceInventario(usuario) !== "lectura";
  const [regR, opciones] = await Promise.all([
    supabase
      .from("wms_diferencias")
      .select("id, numero, fecha, creado_en, origen, motivo, tienda, producto, unidades, descripcion, compra_codigo, pedido, guia, creado_por, creado_por_nombre, pruebas, anulado_en, reclamo_resultado, merma_aprobada_en, movimiento_id, cobrado_en")
      .eq("pais_id", pais.id)
      .order("creado_en", { ascending: false })
      .limit(300),
    puedeRegistrar ? obtenerOpcionesSkuMaestro(supabase) : Promise.resolve([]),
  ]);
  const crudos = (regR.data ?? []) as Record<string, unknown>[];
  const firmas = await firmarPruebas(supabase, crudos.slice(0, 80).flatMap((r) => leerPruebas(r.pruebas).map((p) => p.ruta)));
  const registros: RegistroVista[] = crudos.map((r) => ({
    id: String(r.id),
    numero: Number(r.numero),
    fecha: String(r.fecha),
    creadoEn: String(r.creado_en),
    origen: String(r.origen),
    motivo: String(r.motivo),
    tienda: String(r.tienda),
    producto: String(r.producto),
    unidades: Number(r.unidades),
    descripcion: (r.descripcion as string | null) ?? null,
    compra: (r.compra_codigo as string | null) ?? null,
    pedido: (r.pedido as string | null) ?? null,
    guia: (r.guia as string | null) ?? null,
    por: (r.creado_por_nombre as string | null) ?? null,
    pruebas: leerPruebas(r.pruebas).flatMap((p) => (firmas.has(p.ruta) ? [{ url: firmas.get(p.ruta)!, video: p.video }] : [])),
    anulado: !!r.anulado_en,
    // Una baja de stock que todavía no se pasó a Finanzas: quien puede la pasa desde aquí (solo Panamá).
    porPasar: enPanama && r.origen === "baja_total" && !r.anulado_en,
    anulable: puedeRegistrar && r.origen !== "baja_total" && (r.creado_por === usuario.id || puedeTransferir) && !r.reclamo_resultado && !r.merma_aprobada_en && !r.movimiento_id && !r.cobrado_en,
  }));

  return (
    <Pagina ancho="ancha" className="flex flex-col gap-4">
      <EncabezadoPagina titulo="Defectuosos" oculto />
      {eB ? (
        <p role="alert" className="m-0 rounded-lg border border-border bg-card px-4 py-3 text-sm text-destructive">
          No se pudieron cargar las bodegas.
        </p>
      ) : (
        <>
          <TablaDefectuosos filas={filas} bodegas={bodegas.filter((b) => b.activa !== false).map((b) => ({ id: b.id, nombre: b.nombre }))} puedeTransferir={puedeTransferir} puedeEnviar={puedeEnviar} />
          <Retenidos filas={retenidos} />
          <RegistrosDefectuosos registros={registros} opciones={opciones} bodegas={bodegas.filter((b) => b.activa !== false).map((b) => ({ id: b.id, nombre: b.nombre }))} puedeEscribir={puedeRegistrar} sinTabla={!!regR.error} pais={pais.codigo} puedePasar={puedeEnviar} />
        </>
      )}
    </Pagina>
  );
}
