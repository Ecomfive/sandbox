import { PreguntasReporteria } from "@/components/reporteria/preguntas";
import { observacionesAbiertas } from "@/lib/reporteria/datos";
import { pagosAdelantados } from "@/lib/tienda/adelantado-servidor";
import { AvisoConexion, BarraTienda, FaltaMigracionTienda, SinTiendas, rutaCon } from "@/components/tienda/barra-tienda";
import { EncabezadoPagina } from "@/components/ui/encabezado-pagina";
import { Pagina } from "@/components/ui/pagina";
import { InstruccionesLilibot } from "@/components/extension/instrucciones-lilibot";
import { PAIS_DE_LILIBOT } from "@/lib/tienda/lilibot";
import { requirePanel } from "@/lib/auth";
import { getPaisActual } from "@/lib/pais";
import { createServiceClient } from "@/lib/supabase/server";
import { periodoElegido } from "@/lib/tienda/datos";
import { tiendasDeLaPersona } from "@/lib/tienda/acceso";
import { after } from "next/server";
import { pedidosDeTiendas } from "@/lib/tienda/datos-finanzas";
import { entregasDeOrdenes, guiasDeOrdenes } from "@/lib/tienda/entregas-monday";
import { guiasSinCargar } from "@/lib/tienda/guias-solas";
import { novedadesPendientes } from "@/lib/tienda/novedades-servientrega-datos";
import { VISTAS_ATC } from "@/lib/tienda/gestion-atc";
import { etiquetaPostventa, postventaDePedidos } from "@/lib/tienda/postventa-tienda";
import { revisarSiHaceFalta } from "@/lib/tienda/conectar-shopify";
import { hoyPanama } from "@/lib/tienda/programados";
import { programadosDeTiendas } from "@/lib/tienda/programados-datos";
import { pedidosEnServientrega } from "@/lib/tienda/en-servientrega-datos";
import { ActualizarEstadosPedidos } from "./actualizar-estados";
import { turnosDeHoy } from "@/lib/tienda/lecturas-siscore";
import { PAIS_DE_DROP } from "@/lib/plataformas";
import { ExtensionesDelEquipo } from "@/components/extension/extensiones-del-equipo";
import { PedidosTienda } from "./pedidos-tienda";
import { PreciosPorAprobar } from "@/components/tienda/precios-por-aprobar";

export const metadata = { title: "Pedidos de tienda" };

export const dynamic = "force-dynamic";
// Armar la ficha de un producto con IA (lee Shopify y las imágenes) corre desde una acción de esta página y puede tardar.
export const maxDuration = 120;

/**
 * Gestión de tienda › Pedidos (3 nov 2026): los pedidos de Shopify de las tiendas del país (todas o una), del periodo elegido, con el tablero de
 * estados arriba, como la pantalla de pedidos de Mi Reto Digital. Llegan de Shopify al conectar cada tienda (solo lectura); hasta entonces está vacía.
 * Desde el 20 nov 2026 (pedido de Hernán) no hay «Todas las tiendas»: ese tablero pasó a Desempeño y hoy es «Todas las tiendas» del Dashboard de tienda y aquí
 * se abre la primera tienda. Al lado de las tiendas, «Asesores» (`/tienda-pedidos/asesores`) para quien tiene ese permiso (la encargada de atención).
 */
export default async function PedidosTiendaPage({ searchParams }: { searchParams: Promise<{ [k: string]: string | string[] | undefined }> }) {
  const supabase = createServiceClient();
  // La sesión y el país a la vez (21 dic 2026, velocidad).
  const [usuario, sp, pais] = await Promise.all([requirePanel("/tienda-pedidos", "tienda-pedidos"), searchParams, getPaisActual(supabase)]);
  // Solo las tiendas de la persona (17 nov 2026: quien tiene tiendas limitadas, como la gente de Nuvo, ve solo las suyas y nunca «Todas»).
  const { tiendas, tienda: elegida, faltaMigracion } = await tiendasDeLaPersona(supabase, pais.id, sp.tienda);
  // Sin tienda elegida, la primera (20 nov 2026: el tablero de todas pasó a Desempeño).
  const tienda = elegida ?? tiendas[0] ?? null;
  const eleccion = periodoElegido(sp);
  const miradas = tienda ? [tienda] : tiendas;
  // La revisión de Shopify (por si se perdió algún aviso), después de mostrar la página y como mucho cada 10 minutos.
  // Solo la tienda que se mira (14 nov 2026: «si abro Kenku, que se actualice Kenku»); con «Todas», todas.
  after(() => revisarSiHaceFalta(createServiceClient(), miradas));
  const ids = miradas.map((t) => t.id);
  // Las tiendas sin conectar muestran las órdenes que cargó Finanzas (11 nov 2026; ver src/lib/tienda/ordenes-finanzas.ts).
  // Cada consulta sale apenas tiene lo que necesita (7 dic 2026, velocidad): antes iban una detrás de otra después de los pedidos.
  const leyendoPedidos = pedidosDeTiendas(supabase, miradas, pais.codigo, eleccion);
  const hoy = hoyPanama();
  const [{ pedidos, fuente, periodo }, sinVincular, entregas, sinCargar, novedades, casos, programados, enServientrega, adelantados, preguntas, lecturasHoy] = await Promise.all([
    leyendoPedidos,
    ids.length
      ? supabase
          .from("tienda_variantes")
          .select("id", { count: "exact", head: true })
          .in("tienda_id", ids)
          .is("sku_maestro_id", null)
          .eq("no_fisico", false)
          .eq("en_shopify", true)
          .eq("estado_shopify", "active")
          .then((r) => r.count ?? 0)
      : Promise.resolve(0),
    // Lo que dice Monday (ciudad) o SISCORE (interior) de los que van en camino (13 nov 2026): el pedido sale «En camino · POSPUESTO», etc.
    leyendoPedidos.then((r) => {
      const enCamino = r.pedidos.filter((p) => p.estado === "en_camino").map((p) => p.id);
      return enCamino.length ? Promise.all([entregasDeOrdenes(supabase, enCamino), guiasDeOrdenes(supabase, enCamino)]) : null;
    }),
    // Las guías de SISCORE que no entraron solas en Shopify (24 nov 2026): la vista «Guía sin cargar».
    guiasSinCargar(supabase, ids),
    // Las novedades de Servientrega sin gestionar (1 dic 2026, migración 0382): en rojo y en la vista «Novedad Servientrega».
    novedadesPendientes(supabase, ids),
    // Los cambios, reembolsos, retiros y complementos de Monday (14 nov 2026): la etiqueta del caso más reciente de cada pedido.
    leyendoPedidos.then((r) => postventaDePedidos(supabase, r.pedidos.map((p) => p.id))),
    // «Programados» (30 nov 2026, migración 0376): los de «novedad» con la fecha que pidió el cliente, de las tiendas que se miran; no dependen del periodo.
    leyendoPedidos.then((r) =>
      programadosDeTiendas(
        supabase,
        miradas.flatMap((t) => {
          const u = r.fuente.unidadDe.get(t.id);
          return u ? [{ id: u, nombre: t.nombre }] : [];
        }),
        `${hoy.slice(0, 8)}01`,
      ),
    ),
    // «En Servientrega sin entregar» (11 dic 2026): con guía y sin entregar, de las tiendas que se miran; no depende del periodo.
    // En Costa Rica no hay Servientrega (el despacho es Drop).
    pais.codigo === PAIS_DE_DROP || pais.codigo === PAIS_DE_LILIBOT ? Promise.resolve([]) : pedidosEnServientrega(supabase, ids, hoy),
    // Los pagados por adelantado que esperan a Conciliación (27 dic 2026): no están listos para despacho.
    pagosAdelantados(supabase),
    // Lo que la Reportería le pregunta a ATC, de las tiendas que la persona puede ver (26 dic 2026: a la vez que lo demás, no después).
    leyendoPedidos.then((r) => observacionesAbiertas(supabase, tiendas.flatMap((t) => r.fuente.unidadDe.get(t.id) ?? []), "atc")),
    // Las últimas lecturas de Servientrega de la tienda (31 dic 2026): si se actualizó en la mañana, la tarde y la noche.
    tienda
      ? supabase.from("tienda_guias_lecturas").select("fin, iniciado_por_nombre").eq("tienda_id", tienda.id).eq("estado", "listo").not("fin", "is", null).order("fin", { ascending: false }).limit(30).then((r) => r.data ?? [])
      : Promise.resolve([]),
  ]);
  // Costa Rica despacha por Drop: sin Monday ni SISCORE (nada de «Actualizar estados»); en su lugar, lo que iComfly ya da por entregado y Shopify no.
  const esDrop = pais.codigo === PAIS_DE_DROP;
  for (const p of pedidos) {
    if (p.estado === "en_camino" && entregas) p.entrega = entregas[1].get(p.id) ?? entregas[0].get(p.id) ?? null;
    p.guiaSinCargar = sinCargar.get(p.id) ?? null;
    p.novedadServientrega = novedades.get(p.id) ?? null;
    p.esperaPago = adelantados.enEspera.has(p.id);
    p.postventa = etiquetaPostventa(casos.get(p.id));
  }
  return (
    <Pagina ancho="ancha" className="flex flex-col gap-5">
      <EncabezadoPagina titulo="Pedidos de tienda" oculto>
        Los pedidos de Shopify de las tiendas de {pais.nombre}. Llegan al instante al conectar cada tienda.
      </EncabezadoPagina>
      <ExtensionesDelEquipo />
      {faltaMigracion ? (
        <FaltaMigracionTienda />
      ) : !tiendas.length ? (
        <SinTiendas pais={pais.nombre} />
      ) : (
        <>
          <BarraTienda
            ruta="/tienda-pedidos"
            tiendas={tiendas}
            tiendaId={tienda?.id ?? null}
            periodo={periodo}
            sinTodas
            enlaces={[
              ...(usuario.modulos.includes("tienda-asesores") ? [{ texto: "Asesores", href: rutaCon("/tienda-pedidos/asesores", { periodo: texto(sp.periodo), desde: texto(sp.desde), hasta: texto(sp.hasta) }), activo: false }] : []),
              ...(usuario.modulos.includes("tienda-jornada") ? [{ texto: "Jornada", href: "/tienda-pedidos/jornada", activo: false }] : []),
            ]}
          />
          {pais.codigo === PAIS_DE_LILIBOT && <InstruccionesLilibot />}
          {!esDrop && pais.codigo !== PAIS_DE_LILIBOT && !usuario.modulosSoloLectura.includes("tienda-pedidos") && (
            <ActualizarEstadosPedidos
              tiendaId={tienda?.id ?? null}
              tiendaNombre={tienda?.nombre ?? null}
              ultimaSiscore={null}
              turnos={turnosDeHoy(lecturasHoy.map((l) => ({ fin: l.fin as string | null, por: (l.iniciado_por_nombre as string | null) ?? null })), new Date().toISOString())}
            />
          )}
          {/* «El cliente muestra otro precio» (29 dic 2026, Ficha A4): el delivery espera en la puerta; se responde aquí. */}
          <PreciosPorAprobar unidades={miradas.flatMap((t) => fuente.unidadDe.get(t.id) ?? [])} />
          <PreguntasReporteria preguntas={preguntas} puedeResponder={!usuario.modulosSoloLectura.includes("tienda-pedidos")} conEnlace />
          <AvisoConexion tiendas={miradas} finanzas={fuente} />
          <PedidosTienda
            pedidos={pedidos}
            codigoPais={pais.codigo}
            tiendas={Object.fromEntries(tiendas.map((t) => [t.id, t.nombre]))}
            tiendasChat={miradas.map((t) => t.id)}
            sinVincular={sinVincular}
            conectada={miradas.some((t) => t.estado === "conectada" || fuente.unidadDe.has(t.id))}
            abrirInicial={typeof sp.pedido === "string" && /^[0-9a-f-]{36}$/i.test(sp.pedido) ? sp.pedido : null}
            programados={programados}
            enServientrega={enServientrega}
            hoy={hoy}
            vistaInicial={typeof sp.vista === "string" && (sp.vista === "servientrega" || VISTAS_ATC.some((v) => v.id === sp.vista)) ? sp.vista : null}
          />
        </>
      )}
    </Pagina>
  );
}

/** Un parámetro de la dirección como texto (o null). */
const texto = (x: string | string[] | undefined) => (typeof x === "string" && x ? x : null);
