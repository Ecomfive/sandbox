import { cronometro } from "@/lib/tiempos-pagina";
import { after } from "next/server";
import { AvisoConexion, BarraTienda, FaltaMigracionTienda, SinTiendas, rutaCon } from "@/components/tienda/barra-tienda";
import { EncabezadoPagina } from "@/components/ui/encabezado-pagina";
import { Pagina } from "@/components/ui/pagina";
import { requireModulo } from "@/lib/auth";
import { getPaisActual } from "@/lib/pais";
import { createServiceClient } from "@/lib/supabase/server";
import { revisarSiHaceFalta } from "@/lib/tienda/conectar-shopify";
import { etapaConfirmacion, resumirConfirmacion } from "@/lib/tienda/confirmacion";
import { cargarEquipoConfirmacion } from "@/lib/tienda/confirmacion-datos";
import { calcularRitmoConfirmacion } from "@/lib/tienda/confirmacion-equipo";
import { contarOrigen } from "@/lib/tienda/origen-pedido";
import { periodoElegido, type PedidoFila } from "@/lib/tienda/datos";
import { tiendasDeLaPersona } from "@/lib/tienda/acceso";
import { fuenteFinanzas, pedidosDeTiendas } from "@/lib/tienda/datos-finanzas";
import { diaPanama } from "@/lib/tienda/resumen";
import { ConfirmacionTienda } from "./confirmacion-tienda";

export const metadata = { title: "Confirmación de tienda" };

export const dynamic = "force-dynamic";
// Armar la ficha de un producto con IA desde la ficha del pedido (lee Shopify y las imágenes) puede tardar.
export const maxDuration = 120;

/** Hasta dónde se buscan pedidos sin confirmar, aunque el periodo elegido sea más corto (en Mi Reto Digital la cola es «todos los pendientes»). */
const DIAS_COLA = 60;

/** La hora de ahora, para «cuánto lleva esperando» (se calcula una vez en el servidor). */
const ahoraMismo = () => Date.now();

/**
 * Gestión de tienda › Confirmación (12 nov 2026, como la pantalla de Mi Reto Digital): la cola de pedidos sin confirmar (lo más viejo arriba), los
 * que esperan respuesta del cliente, los confirmados y cancelados del periodo y la tasa de confirmación contra la meta. Solo lectura: lo marca el
 * equipo en Shopify con etiquetas. Programados: la fecha que pidió el cliente, leída de la nota del pedido (así la deja el equipo al confirmar).
 */
export default async function ConfirmacionTiendaPage({ searchParams }: { searchParams: Promise<{ [k: string]: string | string[] | undefined }> }) {
  const supabase = createServiceClient();
  // La sesión y el país a la vez (21 dic 2026, velocidad).
  const sp0 = await searchParams;
  const crono = cronometro(sp0.tiempos === "1");
  const [usuario, sp, pais] = await crono.tramo("sesion", Promise.all([requireModulo("tienda-confirmacion"), searchParams, getPaisActual(supabase)]));
  // Solo las tiendas de la persona (17 nov 2026: quien tiene tiendas limitadas, como la gente de Nuvo, ve solo las suyas y nunca «Todas»).
  const { tiendas, tienda, limitado, faltaMigracion } = await crono.tramo("tiendas", tiendasDeLaPersona(supabase, pais.id, sp.tienda));
  const eleccion = periodoElegido(sp);
  const miradas = tienda ? [tienda] : tiendas;
  // Solo la tienda que se mira (14 nov 2026: «si abro Kenku, que se actualice Kenku»); con «Todas», todas.
  after(() => revisarSiHaceFalta(createServiceClient(), miradas));
  // De los 60 días, solo los de Shopify sin confirmar o confirmados (18 nov 2026, velocidad: eran ~140 de 9.146); el periodo elegido va completo pero
  // liviano: de él solo se cuentan confirmados y cancelados (sus listas se piden al pulsar la tarjeta, `pedidosDeEtapa`).
  const leyendoPedidos = crono.tramo("pedidos", pedidosDeTiendas(supabase, miradas, pais.codigo, eleccion, { minDias: DIAS_COLA, abiertos: ["nuevo", "confirmado"], periodoLiviano: true }));
  const ahora = ahoraMismo();
  const hoy = diaPanama(new Date(ahora).toISOString());
  // «El equipo» se lee a la vez que los pedidos y no después (7 dic 2026, velocidad); de ellos solo necesita saber cuáles están programados.
  const programadosIds = leyendoPedidos.then((r) => new Set(r.pedidos.filter((p) => (p.estado === "nuevo" || p.estado === "confirmado") && p.programado).map((p) => p.id)));
  programadosIds.catch(() => undefined);
  const leyendoEquipo = crono.tramo("equipo", fuenteFinanzas(supabase, miradas, pais.codigo).then((f) =>
    cargarEquipoConfirmacion({ supabase, miradas, unidadDe: f.unidadDe, desde: hoy, hasta: hoy, ahora, programadosIds }),
  ));
  const [{ pedidos, fuente, periodo }, equipoHoy] = await Promise.all([leyendoPedidos, leyendoEquipo]);
  const delPeriodo = pedidos.filter((p) => diaPanama(p.creado) >= periodo.desde && diaPanama(p.creado) <= periodo.hasta);
  // La tasa del periodo y, si se miran varias tiendas, la de cada una (como Mi Reto Digital la da por país).
  const grupos = new Map<string, PedidoFila[]>();
  for (const p of delPeriodo) grupos.set(p.tiendaId, [...(grupos.get(p.tiendaId) ?? []), p]);
  const nombreDe = new Map(tiendas.map((t) => [t.id, t.nombre]));
  // Los confirmados, según por dónde entraron: la página de la tienda o una conversación de WhatsApp (1 dic 2026).
  const confirmados = (ps: PedidoFila[]) => ps.filter((p) => etapaConfirmacion(p) === "confirmado");
  const porTienda =
    miradas.length > 1
      ? [...grupos].map(([id, ps]) => ({ id, nombre: nombreDe.get(id) ?? "—", pedidos: ps.length, ...resumirConfirmacion(ps), origen: contarOrigen(confirmados(ps)) })).sort((a, b) => b.pedidos - a.pedidos)
      : [];
  const texto = (x: string | string[] | undefined) => (typeof x === "string" && x ? x : null);
  const consulta = { tienda: tienda?.id ?? null, periodo: texto(sp.periodo), desde: texto(sp.desde), hasta: texto(sp.hasta) };
  // La cola: los sin confirmar que llegaron de Shopify (los del Excel de Finanzas son una foto vieja: ya no se gestionan), lo más viejo arriba.
  const sinConfirmar = pedidos.filter((p) => p.estado === "nuevo" && !p.sinHora).sort((a, b) => a.creado.localeCompare(b.creado));
  // Programados: los que todavía no salen (sin confirmar o confirmados) y tienen fecha en la nota, por fecha (12 nov 2026).
  const programados = pedidos
    .filter((p) => (p.estado === "nuevo" || p.estado === "confirmado") && p.programado)
    .sort((a, b) => a.programado!.fecha.localeCompare(b.programado!.fecha));
  const ritmo = calcularRitmoConfirmacion({
    pendientes: sinConfirmar.length,
    confirmadosHoy: equipoHoy.reduce((s, f) => s + f.confirmados, 0),
    minutosActivosHoy: equipoHoy.reduce((s, f) => s + f.minutosActivos, 0),
  });
  return (
    <Pagina ancho="ancha" className="flex flex-col gap-5">
      {crono.texto() && <p data-tiempos className="m-0 text-xs text-muted-foreground">{crono.texto()}</p>}
      <EncabezadoPagina titulo="Confirmación" oculto>
        Los pedidos de las tiendas de {pais.nombre} por confirmar, esperando respuesta, confirmados y cancelados.
      </EncabezadoPagina>
      {faltaMigracion ? (
        <FaltaMigracionTienda />
      ) : !tiendas.length ? (
        <SinTiendas pais={pais.nombre} />
      ) : (
        <>
          <BarraTienda
            ruta="/tienda-pedidos/confirmacion"
            tiendas={tiendas}
            tiendaId={tienda?.id ?? null}
            periodo={periodo}
            sinTodas={limitado}
            enlaces={[
              { texto: "Por atender", href: rutaCon("/tienda-pedidos/confirmacion/por-atender", { tienda: tienda?.id }), activo: false },
              { texto: "Plantillas", href: rutaCon("/tienda-pedidos/confirmacion/plantillas", { tienda: tienda?.id }), activo: false },
            ]}
          />
          <AvisoConexion tiendas={miradas} finanzas={fuente} />
          <ConfirmacionTienda
            key={JSON.stringify(consulta)}
            sinConfirmar={sinConfirmar}
            programados={programados}
            resumen={resumirConfirmacion(delPeriodo)}
            totalPeriodo={delPeriodo.length}
            origen={contarOrigen(confirmados(delPeriodo))}
            porTienda={porTienda}
            consulta={consulta}
            periodo={periodo.etiqueta.toLowerCase()}
            codigoPais={pais.codigo}
            tiendas={Object.fromEntries(tiendas.map((t) => [t.id, t.nombre]))}
            tiendasChat={miradas.map((t) => t.id)}
            equipoInicial={equipoHoy}
            ritmo={ritmo}
            ahora={ahora}
            hoy={hoy}
            puedeEscribir={["tienda-pedidos", "tienda-confirmacion"].some((m) => usuario.modulos.includes(m) && !usuario.modulosSoloLectura.includes(m))}
          />
        </>
      )}
    </Pagina>
  );
}
