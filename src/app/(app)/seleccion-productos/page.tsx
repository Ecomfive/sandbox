import { EncabezadoPagina } from "@/components/ui/encabezado-pagina";
import { Pagina } from "@/components/ui/pagina";
import { requireModulo } from "@/lib/auth";
import { getPaisActual } from "@/lib/pais";
import { idsPaisesPermitidos } from "@/lib/seguridad/fila-pais";
import { cargarOrigenes, COLUMNAS_ORIGEN, paisDelPanel } from "@/lib/testing/origen-seleccion-datos";
import { cargarRepetidos } from "@/lib/scraping/referencias";
import { PanelVentas } from "@/components/testing/panel-ventas";
import { cargarSenalesDeVentas } from "@/lib/testing/senales-ventas-datos";
import { ajusteDeTipo, senalesParaPantalla } from "@/lib/testing/senales-ventas";
import { createServiceClient } from "@/lib/supabase/server";
import { traerTodasLasFilas } from "@/lib/supabase/paginar";
import { cargarIndicesCruce, cruzarFilas } from "@/lib/testing/cruce-datos";
import { probabilidadWinner, tasasHistoricas } from "@/lib/productos-test/automatico";
import { ajusteAdsLibrary } from "@/lib/testing/banco-videos";
import { esApto } from "@/lib/testing/revision-video";
import type { FilaSeleccion } from "./def-seleccion";
import { TablaSeleccion } from "./tabla-seleccion";

export const metadata = { title: "Selección de productos" };

export const dynamic = "force-dynamic";

// La revisión de un video con IA (desde la ficha) tarda hasta un par de minutos: Gemini sube, procesa y mira el video.
export const maxDuration = 300;

const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));

/**
 * Testing Lab › Selección: el tablero donde caen los candidatos de las fuentes (o los que se crean a mano) y se decide
 * cuáles se testean. Es un solo panel para todos los países (24 dic 2026, Hernán): no depende de la barra de arriba; cada fila dice de qué
 * país y proveedor vino, y todo se trabaja para Panamá.
 */
export default async function SeleccionProductosPage({ searchParams }: { searchParams: Promise<{ abrir?: string }> }) {
  const { abrir } = await searchParams;
  const usuario = await requireModulo("seleccion-productos");
  const supabase = createServiceClient();
  // Se pide ya, para que no espere a la lista (el error se atiende abajo, donde se usa).
  const indicesCruce = cargarIndicesCruce(supabase);
  indicesCruce.catch(() => null);
  const [panel, visibles] = await Promise.all([paisDelPanel(supabase), idsPaisesPermitidos(supabase, usuario.paisesPermitidos)]);
  // El país donde se testea: de ahí salen las probabilidades y lo que se vende hoy.
  const pais = panel ?? (await getPaisActual(supabase));
  let consulta = supabase
    .from("wms_seleccion_productos")
    .select(`id, numero, nombre, estado, fuente, codigo_fuente, fecha_captacion, foto_url, url_pagina, url_ad_library, costo_proveedor, precio_venta, categoria, responsable_id, notas, creado_en, motivo_descarte, precio_original, moneda_original, ${COLUMNAS_ORIGEN}, perfiles!wms_seleccion_productos_responsable_id_fkey(nombre, email)`)
    .order("numero", { ascending: false })
    .limit(1000);
  if (visibles) consulta = consulta.in("pais_id", visibles);
  const [filasR, perfilesR, categoriasR, ofertasR, repetidosEn, testsHechos, adsR, videosBanco, buscandoR] = await Promise.all([
    consulta,
    supabase.from("perfiles").select("id, nombre, email").eq("activo", true).order("nombre"),
    // Las categorías que ya usan Test productos y la propia Selección, para sugerirlas al escribir.
    supabase.from("wms_productos_test").select("categoria").not("categoria", "is", null).limit(1000),
    supabase.from("wms_seleccion_ofertas").select("seleccion_id"),
    cargarRepetidos(supabase),
    // Los tests ya terminados del país: de ahí sale la probabilidad de winner de cada candidato (14 dic 2026).
    traerTodasLasFilas<{ estado: string; categoria: string | null; metrica_oferta: number | string | null }>((desde, hasta) =>
      supabase.from("wms_productos_test").select("estado, categoria, metrica_oferta").eq("pais_id", pais.id).in("estado", ["winner", "enviado_a_compras", "fallido"]).order("id").range(desde, hasta),
    ).catch(() => []),
    // Banco de videos (migración 1022): las señales de Ads Library y los videos de cada fila. Sin la migración, la tabla sale igual.
    supabase.from("wms_seleccion_productos").select("id, ads_anunciantes, ads_dias_max").not("ads_leido_en", "is", null).limit(1000),
    // Con la revisión (migración 1030) se cuentan los aptos; sin ella, todos los que tienen archivo cuentan como sin revisar.
    traerTodasLasFilas<{ seleccion_id: string; elegido: boolean; archivo_ruta: string | null; revision?: string | null }>((desde, hasta) =>
      supabase.from("testing_videos").select("seleccion_id, elegido, archivo_ruta, revision").order("id").range(desde, hasta),
    ).catch(() =>
      traerTodasLasFilas<{ seleccion_id: string; elegido: boolean; archivo_ruta: string | null; revision?: string | null }>((desde, hasta) =>
        supabase.from("testing_videos").select("seleccion_id, elegido, archivo_ruta").order("id").range(desde, hasta),
      ).catch(() => []),
    ),
    // «Buscar 10 videos» (migración 1220): los que se están revisando ahora. Sin la migración, ninguno.
    supabase.from("wms_seleccion_productos").select("id").eq("videos_busqueda->>estado", "procesando").limit(200),
  ]);
  const [origenes, cruces, senales] = await Promise.all([
    cargarOrigenes(supabase, filasR.data ?? []),
    // «¿Lo tenemos?» (29 dic 2026): se vuelve a comparar cada vez que se abre, porque lo nuestro cambia y las fotos se leen después.
    cruzarFilas(supabase, (filasR.data ?? []).filter((f) => f.estado !== "descartado"), indicesCruce)
      .then((r) => r.de)
      .catch(() => null),
    // Lo que vende en campañas y lo que han dado los tests, por tipo de producto (23 dic 2026): suma al cálculo de cada candidato y al panel de arriba.
    cargarSenalesDeVentas(supabase, pais.id).catch(() => null),
  ]);
  const adsDe = new Map((adsR.error ? [] : (adsR.data ?? [])).map((a) => [a.id as string, { anunciantes: a.ads_anunciantes as number | null, diasMax: a.ads_dias_max as number | null }]));
  const buscando = new Set((buscandoR.error ? [] : (buscandoR.data ?? [])).map((b) => b.id as string));
  const videosDe = new Map<string, { total: number; elegidos: number; aptos: number }>();
  for (const v of videosBanco) {
    const c = videosDe.get(v.seleccion_id) ?? { total: 0, elegidos: 0, aptos: 0 };
    c.total++;
    if (v.elegido) c.elegidos++;
    if (v.archivo_ruta && esApto(v.revision)) c.aptos++;
    videosDe.set(v.seleccion_id, c);
  }
  const tasas = tasasHistoricas(testsHechos.map((t) => ({ estado: t.estado, categoria: t.categoria, oferta: num(t.metrica_oferta) })));
  const ofertasDe = new Map<string, number>();
  for (const o of ofertasR.data ?? []) ofertasDe.set(o.seleccion_id, (ofertasDe.get(o.seleccion_id) ?? 0) + 1);

  if (filasR.error) {
    return (
      <Pagina ancho="ancha" className="flex flex-col gap-6">
        <EncabezadoPagina titulo="Selección de productos" oculto />
        <p role="alert" className="rounded-lg border border-border bg-card px-4 py-3 text-sm text-destructive">
          No se pudo cargar la selección. Falta correr en Supabase las migraciones 0104 y 0107.
        </p>
      </Pagina>
    );
  }

  const filas: FilaSeleccion[] = (filasR.data ?? []).map((f) => {
    const base = probabilidadWinner({ categoria: f.categoria, precioVenta: num(f.precio_venta) }, tasas);
    const ads = adsDe.get(f.id) ?? null;
    // La señal de Ads Library ajusta la estimación (si hay historia para estimar).
    const ajuste = ads ? ajusteAdsLibrary(ads) : null;
    const conAds = base && ajuste && ajuste.factor !== 1 ? { porcentaje: Math.round(Math.min(90, Math.max(2, base.porcentaje * ajuste.factor))), motivos: [...base.motivos, ...ajuste.motivos] } : base ? { ...base, motivos: [...base.motivos, ...(ajuste?.motivos ?? [])] } : null;
    // El tipo de producto (suplemento, belleza, otros) por su nombre: lo que han dado los tests de su tipo mueve el número, atenuado; lo que se vende hoy de su tipo en campañas se explica.
    const tipo = ajusteDeTipo(f.nombre, senales);
    const estimacion = conAds && tipo ? { porcentaje: Math.round(Math.min(90, Math.max(2, conAds.porcentaje * tipo.factor))), motivos: [...conAds.motivos, ...tipo.motivos] } : conAds;
    const banco = videosDe.get(f.id);
    const r = (Array.isArray(f.perfiles) ? f.perfiles[0] : f.perfiles) as { nombre: string | null; email: string } | null;
    return {
      id: f.id,
      numero: f.numero,
      nombre: f.nombre,
      estado: f.estado,
      fuente: f.fuente,
      codigoFuente: f.codigo_fuente,
      origenPais: origenes.get(f.id)?.pais ?? null,
      proveedor: origenes.get(f.id)?.proveedor ?? null,
      fechaCaptacion: f.fecha_captacion,
      fotoUrl: f.foto_url,
      urlPagina: f.url_pagina,
      urlAdLibrary: f.url_ad_library,
      costoProveedor: num(f.costo_proveedor),
      precioVenta: num(f.precio_venta),
      categoria: f.categoria,
      responsableId: f.responsable_id,
      responsableNombre: r ? r.nombre || r.email : null,
      notas: f.notas,
      creadoEn: f.creado_en,
      motivoDescarte: f.motivo_descarte,
      prioridad: [...(repetidosEn.get(f.id) ?? [])],
      ofertas: ofertasDe.get(f.id) ?? 0,
      precioOriginal: num(f.precio_original),
      monedaOriginal: f.moneda_original,
      probWinner: estimacion?.porcentaje ?? null,
      probMotivos: estimacion?.motivos ?? [],
      videos: banco?.total ?? 0,
      videosElegidos: banco?.elegidos ?? 0,
      videosAptos: banco?.aptos ?? 0,
      buscandoVideos: buscando.has(f.id),
      adsAnunciantes: ads?.anunciantes ?? null,
      adsDiasMax: ads?.diasMax ?? null,
      cruce: cruces?.get(f.id) ?? null,
    };
  });
  const responsables = (perfilesR.data ?? []).map((p) => ({ id: p.id as string, nombre: (p.nombre as string | null) || (p.email as string) }));
  const categorias = [...new Set([...(categoriasR.data ?? []).map((c) => String(c.categoria).trim()), ...filas.map((f) => f.categoria ?? "")].filter(Boolean))].sort((a, b) => a.localeCompare(b));

  return (
    <Pagina ancho="ancha" className="flex flex-col gap-6">
      <EncabezadoPagina titulo="Selección de productos" oculto />
      <PanelVentas senales={senalesParaPantalla(senales, usuario.modulos.includes("anuncios-meta"))} verDinero={usuario.modulos.includes("anuncios-meta")} partes={["buscar", "productos", "apagados", "tests"]} titulo="Qué buscar: lo que se vende hoy y lo que han dado los tests" />
      <TablaSeleccion
        filas={filas}
        codigoPais={pais.codigo}
        puedeEscribir={!usuario.modulosSoloLectura.includes("seleccion-productos")}
        responsables={responsables}
        categorias={categorias}
        abrirId={abrir && filas.some((f) => f.id === abrir) ? abrir : null}
      />
    </Pagina>
  );
}
