import { RastreoAutomatico } from "@/components/tienda/rastreo-cr";
import { CambiosPendientesDrop } from "@/components/tienda/direccion-drop";
import { after } from "next/server";
import { AvisoConexion, BarraTienda, FaltaMigracionTienda, SinTiendas } from "@/components/tienda/barra-tienda";
import { EncabezadoPagina } from "@/components/ui/encabezado-pagina";
import { Pagina } from "@/components/ui/pagina";
import { InstruccionesLilibot } from "@/components/extension/instrucciones-lilibot";
import { PAIS_DE_LILIBOT } from "@/lib/tienda/lilibot";
import { requireModulo } from "@/lib/auth";
import { formatearMomento } from "@/lib/formato";
import { getPaisActual } from "@/lib/pais";
import { createServiceClient } from "@/lib/supabase/server";
import { revisarSiHaceFalta } from "@/lib/tienda/conectar-shopify";
import { tiendasDeLaPersona } from "@/lib/tienda/acceso";
import { entregasDeOrdenes, guiasDeOrdenes } from "@/lib/tienda/entregas-monday";
import { etapaConEntrega, etapaLogistica, razonAVerificar } from "@/lib/tienda/logistica";
import { gestionVigente, huellaGestion, type RegistroGestion } from "@/lib/tienda/logistica-gestion";
import { tipoPrincipal } from "@/lib/tienda/postventa-tienda";
import type { SinPedidoMonday } from "./logistica-tienda";
import { guiasSinPedido } from "@/lib/tienda/guias-sueltas-datos";
import { diaPanama } from "@/lib/tienda/resumen";
import { LeerSiscore } from "./leer-siscore";
import { EstadoLecturasSiscore } from "./estado-lecturas";
import { procesarLecturasHuerfanas } from "@/lib/tienda/procesar-siscore";
import { LogisticaTienda } from "./logistica-tienda";
import { LogisticaDrop } from "./logistica-drop";
import { PAIS_DE_DROP } from "@/lib/plataformas";
import { hoyPanama, periodoDe } from "@/lib/tienda/rango";
import { DIAS_CERRADOS, pedidosDeLogistica, type ParteLogistica } from "@/lib/tienda/logistica-pedidos";
import type { PedidoFila } from "@/lib/tienda/datos";
import { periodoElegido } from "@/lib/tienda/datos";
import { ExtensionesDelEquipo } from "@/components/extension/extensiones-del-equipo";

export const metadata = { title: "Logística de tienda" };

export const dynamic = "force-dynamic";
// Armar la ficha de un producto con IA desde la ficha del pedido (lee Shopify y las imágenes) puede tardar.
export const maxDuration = 120;


const ahoraMismo = () => Date.now();

/**
 * Gestión de tienda › Logística (12 nov 2026, como la pantalla de Mi Reto Digital, con lo que hay): los pedidos confirmados por preparar (listos hoy
 * o programados para después, por la fecha de la nota), los que van en ruta por zona y los demorados. Solo lectura. Shopify no trae la guía ni la
 * entrega de Kenku: lo despachado queda en ruta, con los días contados desde el pedido, salvo lo que Monday (ciudad) marca entregado o rechazado.
 */
export default async function LogisticaTiendaPage({ searchParams }: { searchParams: Promise<{ [k: string]: string | string[] | undefined }> }) {
  const supabase = createServiceClient();
  // La sesión y el país a la vez (21 dic 2026, velocidad).
  const [usuario, sp, pais] = await Promise.all([requireModulo("tienda-logistica"), searchParams, getPaisActual(supabase)]);
  // Solo las tiendas de la persona (17 nov 2026: quien tiene tiendas limitadas, como la gente de Nuvo, ve solo las suyas y nunca «Todas»).
  const { tiendas, tienda, limitado, faltaMigracion } = await tiendasDeLaPersona(supabase, pais.id, sp.tienda);
  const miradas = tienda ? [tienda] : tiendas;
  // Solo la tienda que se mira (14 nov 2026: «si abro Kenku, que se actualice Kenku»); con «Todas», todas.
  after(() => revisarSiHaceFalta(createServiceClient(), miradas));
  // Costa Rica (16 dic 2026): el despacho es Drop, sin Monday ni SISCORE. Se ven los pedidos sin entregar con lo que iComfly sabe de su guía.
  if (pais.codigo === PAIS_DE_DROP) {
    // El periodo (por la fecha del pedido) arranca en «Todo»: los pedidos viejos sin entregar son justo los que hay que ver.
    const hoy = hoyPanama();
    const periodo = { ...periodoDe(periodoElegido(sp, "todo"), hoy), hoy };
    return (
      <Pagina ancho="ancha" className="flex flex-col gap-5">
        <EncabezadoPagina titulo="Logística" oculto>
          Los pedidos de las tiendas de {pais.nombre} en Drop, sin entregar.
        </EncabezadoPagina>
        <ExtensionesDelEquipo />
        {faltaMigracion ? (
          <FaltaMigracionTienda />
        ) : !tiendas.length ? (
          <SinTiendas pais={pais.nombre} />
        ) : (
          <>
            <BarraTienda ruta="/tienda-pedidos/logistica" tiendas={tiendas} tiendaId={tienda?.id ?? null} sinTodas={limitado} periodo={periodo} periodoPorDefecto="todo" />
            <AvisoConexion tiendas={miradas} />
            {/* Actualización automática del estado leyendo la página de rastreo de cada transportadora, con la extensión (19 dic 2026). */}
            <RastreoAutomatico key={tienda?.id ?? "todas"} tiendaId={tienda?.id ?? null} puedeEscribir={!usuario.modulosSoloLectura.includes("tienda-logistica")} />
            {/* Los cambios de dirección que faltan pasar a Drop, con «Actualizar en Drop» (19 dic 2026). */}
            <CambiosPendientesDrop key={`drop-${tienda?.id ?? "todas"}`} tiendaId={tienda?.id ?? null} />
            <LogisticaDrop miradas={miradas} codigoPais={pais.codigo} periodo={periodo} />
          </>
        )}
      </Pagina>
    );
  }
  // Solo los que pueden estar en Logística (18 nov 2026, velocidad): de Shopify, confirmados, en ruta o cerrados por la entrega (no los cancelados ni el Excel).
  // En dos partes (21 dic 2026, velocidad): la página sale con los abiertos y los cerrados llegan detrás (`pedidosCerrados`), sin hacerla esperar.
  const { fuente, abiertos, cerrados } = await pedidosDeLogistica(supabase, miradas, pais.codigo);
  const desde = new Date(ahoraMismo() - DIAS_CERRADOS * 86_400_000).toISOString().slice(0, 10);
  // Lo que se gestiona: los que llegaron de Shopify (los del Excel de Finanzas son una foto vieja), por preparar o en ruta, lo más viejo arriba.
  // Desde el 12 nov 2026 lo que Monday o Servientrega dan por entregado o devuelto pasa a esa fase en la orden: para que las tarjetas Entregados y
  // Rechazados sigan diciendo algo, también van los cerrados por ellos en los últimos días (`DIAS_CERRADOS`).
  const armar = async (parte: ParteLogistica): Promise<PedidoFila[]> => {
    // Copias: la parte de los cerrados se comparte unos segundos entre quienes abren la página.
    const candidatos = parte.pedidos
      .filter((p) => !p.sinHora && etapaLogistica(p.estado) !== null)
      .map((p) => ({ ...p }))
      .sort((a, b) => a.creado.localeCompare(b.creado));
    // Las entregas: de interior, la guía de Servientrega leída de SISCORE; de ciudad, lo registrado en Monday (entregado, rechazado, el repartidor).
    const ids = candidatos.map((p) => p.id);
    const ya = parte.entregasYa;
    const faltan = ya ? ids.filter((id) => !ya.leidos.has(id)) : ids;
    const [entregasNuevas, guiasNuevas, registros] = await Promise.all([entregasDeOrdenes(supabase, faltan), guiasDeOrdenes(supabase, faltan), gestionesDe(supabase, ids)]);
    const entregas = ya ? new Map([...ya.entregas, ...entregasNuevas]) : entregasNuevas;
    const guias = ya ? new Map([...ya.guias, ...guiasNuevas]) : guiasNuevas;
    for (const p of candidatos) {
      const g = guias.get(p.id) ?? null;
      p.entrega = g ?? entregas.get(p.id) ?? null;
      if (g?.guia) {
        p.transportista = "Servientrega";
        p.guia = g.guia;
      } else if (!p.transportista && p.entrega?.repartidor) p.transportista = p.entrega.repartidor;
    }
    // A verificar (13 nov 2026): lo que Monday o Servientrega no dejan asignar solo (en camino sin registro, cerrados que contradicen); van aunque sean viejos.
    for (const p of candidatos) p.aVerificar = razonAVerificar(p);
    // Gestionados (12 dic 2026): lo que una persona marcó (mientras el pedido siga como estaba) o lo que ya trae una etiqueta de motivo MOT-….
    for (const p of candidatos) p.gestion = gestionVigente(registros.get(p.id), huellaGestion(etapaConEntrega(p.estado, p.entrega), p.entrega?.estado), p.etiquetas);
    return candidatos.filter((p) => {
      const e = etapaLogistica(p.estado);
      return e === "por_preparar" || e === "en_ruta" || !!p.aVerificar || (!!p.entrega?.fecha && p.entrega.fecha >= desde);
    });
  };
  const pedidosCerrados = cerrados
    ? cerrados.then(armar).then(
        (pedidos) => ({ pedidos, error: null }),
        () => ({ pedidos: [] as PedidoFila[], error: "No se pudieron cargar los entregados, rechazados y «A verificar» cerrados: recarga la página." }),
      )
    : null;
  const [activos, sinPedido, { data: lecturas }, { data: lecturasPorTienda }] = await Promise.all([
    abiertos.then(armar),
    Promise.all([
      mondaySinPedido(supabase, [...new Set(miradas.map((t) => fuente.unidadDe.get(t.id)).filter((u): u is string => !!u))]),
      // Las guías de SISCORE que no encontraron su pedido (28 dic 2026): salen junto a lo de Monday en «A verificar».
      guiasSinPedido(supabase, miradas.map((t) => t.id), fuente.unidadDe).catch(() => []),
    ]).then(([monday, guias]) => [
      ...monday,
      ...guias.map<SinPedidoMonday>((g) => ({
        guia: g.guia,
        numero: g.factura ?? "sin factura",
        tablero: "Servientrega (SISCORE)",
        estado: g.estado ?? "sin estado",
        nota: [`Guía ${g.guia}`, g.destino, g.recaudo ? `cobra $${g.recaudo.toFixed(2)}` : null, g.posibles.length ? `Puede ser del pedido ${g.posibles.map((p) => p.numero).join(", ")} (mismo cobro; sin guía)` : null].filter(Boolean).join(" · "),
        repartidor: "Servientrega",
        fecha: g.emision,
      })),
    ]),
    // La última lectura de SISCORE de la tienda que se mira (14 nov 2026: van por tienda); con «Todas», la última de cualquiera.
    (tienda ? supabase.from("tienda_guias_lecturas").select("fin").eq("estado", "listo").eq("tienda_id", tienda.id) : supabase.from("tienda_guias_lecturas").select("fin").eq("estado", "listo"))
      .order("fin", { ascending: false })
      .limit(1),
    // La última lectura terminada de cada tienda (31 dic 2026): se ve cuál quedó vieja sin tener que abrir cada tienda.
    supabase.from("tienda_guias_lecturas").select("tienda_id, fin").eq("estado", "listo").not("tienda_id", "is", null).order("fin", { ascending: false }).limit(80),
  ]);
  const ultimaSiscore = (lecturas?.[0]?.fin as string | undefined) ?? null;
  // Leer SISCORE es del equipo de Ecomfive: quien tiene tiendas limitadas (17 nov 2026) no ve el botón.
  const puedeLeer = !usuario.modulosSoloLectura.includes("tienda-logistica") && !limitado;
  // Lo que una lectura de SISCORE dejó sin guardar (la pestaña se tapó o se cerró) se guarda por detrás al abrir Logística (31 dic 2026).
  if (puedeLeer) after(() => procesarLecturasHuerfanas(createServiceClient(), Date.now() + 50_000).then(() => undefined).catch(() => undefined));
  return (
    <Pagina ancho="ancha" className="flex flex-col gap-5">
      <EncabezadoPagina titulo="Logística" oculto>
        Los pedidos de las tiendas de {pais.nombre} por preparar y en ruta.
      </EncabezadoPagina>
      <ExtensionesDelEquipo />
      {faltaMigracion ? (
        <FaltaMigracionTienda />
      ) : !tiendas.length ? (
        <SinTiendas pais={pais.nombre} />
      ) : (
        <>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <BarraTienda ruta="/tienda-pedidos/logistica" tiendas={tiendas} tiendaId={tienda?.id ?? null} sinTodas={limitado} />
            {puedeLeer && pais.codigo !== PAIS_DE_LILIBOT && <LeerSiscore key={tienda?.id ?? "todas"} ultima={ultimaSiscore ? formatearMomento(ultimaSiscore, pais.codigo) : null} tiendaId={tienda?.id ?? null} tiendaNombre={tienda?.nombre ?? null} />}
          </div>
          {puedeLeer && pais.codigo !== PAIS_DE_LILIBOT && <EstadoLecturasSiscore tiendas={tiendas.map((t) => ({ id: t.id, nombre: t.nombre }))} lecturas={(lecturasPorTienda ?? []) as { tienda_id: string; fin: string }[]} />}
          {pais.codigo === PAIS_DE_LILIBOT && <InstruccionesLilibot />}
          <AvisoConexion tiendas={miradas} finanzas={fuente} />
          <LogisticaTienda
            pedidos={activos}
            codigoPais={pais.codigo}
            tiendas={Object.fromEntries(tiendas.map((t) => [t.id, t.nombre]))}
            hoy={diaPanama(new Date(ahoraMismo()).toISOString())}
            sinPedido={sinPedido}
            pedidosCerrados={pedidosCerrados ?? undefined}
            puedeEscribir={!usuario.modulosSoloLectura.includes("tienda-logistica")}
          />
        </>
      )}
    </Pagina>
  );
}

/** Las marcas «Gestionado» de esos pedidos (migración 0392), de 200 en 200. Sin la tabla, ninguna. */
async function gestionesDe(supabase: ReturnType<typeof createServiceClient>, ids: string[]): Promise<Map<string, RegistroGestion>> {
  const mapa = new Map<string, RegistroGestion>();
  // Todos los grupos a la vez (21 dic 2026, velocidad).
  const grupos: string[][] = [];
  for (let i = 0; i < ids.length; i += 200) grupos.push(ids.slice(i, i + 200));
  const respuestas = await Promise.all(grupos.map((g) => supabase.from("tienda_logistica_gestion").select("orden_id, gestionada_en, gestionada_por_nombre, nota, huella").in("orden_id", g)));
  for (const { data, error } of respuestas) {
    if (error) return mapa;
    for (const g of (data ?? []) as { orden_id: string; gestionada_en: string; gestionada_por_nombre: string | null; nota: string | null; huella: string | null }[])
      mapa.set(g.orden_id, { en: g.gestionada_en, por: g.gestionada_por_nombre, nota: g.nota, huella: g.huella });
  }
  return mapa;
}

/** Cuántos días atrás se buscan filas de Monday sin pedido (por la última actualización del ítem). */
const DIAS_SIN_PEDIDO = 45;

/**
 * Las filas de Monday de esas tiendas que no se enlazaron con ningún pedido del sistema (13 nov 2026, «A verificar»: un número mal escrito o un pedido
 * que no entró), actualizadas en los últimos `DIAS_SIN_PEDIDO` días; una por número, la más reciente. Sin la migración, ninguna.
 */
async function mondaySinPedido(supabase: ReturnType<typeof createServiceClient>, unidades: string[]): Promise<SinPedidoMonday[]> {
  if (!unidades.length) return [];
  const desde = new Date(ahoraMismo() - DIAS_SIN_PEDIDO * 86_400_000).toISOString();
  const [{ data, error }, { data: extra }, { data: cfg }, { data: casos }] = await Promise.all([
    supabase
      .from("mon_despachos")
      .select("numero_pedido, tablero_id, estado, estado_asesores, observaciones_asesores, courier, actualizado_monday")
      .is("orden_id", null)
      .is("archivado_en", null)
      .in("unidad_id", unidades)
      .gte("actualizado_monday", desde)
      .order("actualizado_monday", { ascending: false })
      .limit(300),
    supabase.from("mon_tableros_extra").select("tablero_id, nombre"),
    supabase.from("mon_config").select("tablero_id, tablero_nombre").eq("id", 1).maybeSingle(),
    // Los cambios y reembolsos de Monday (migración 0290) cuyo pedido no está en el sistema; sin la tabla, ninguno.
    supabase
      .from("mon_postventa")
      .select("numero_pedido, nombre, tipos, estado, motivo, creado_monday")
      .is("orden_id", null)
      .is("archivado_en", null)
      .in("unidad_id", unidades)
      .gte("creado_monday", desde)
      .order("creado_monday", { ascending: false })
      .limit(100),
  ]);
  if (error) return [];
  const nombres = new Map<string, string>(((extra ?? []) as { tablero_id: string; nombre: string }[]).map((t) => [t.tablero_id, t.nombre]));
  if (cfg?.tablero_id) nombres.set(String(cfg.tablero_id), "Consolidado");
  const vistos = new Set<string>();
  const filas: SinPedidoMonday[] = [];
  for (const x of (data ?? []) as Record<string, string | null>[]) {
    const numero = (x.numero_pedido ?? "").trim();
    if (!numero || vistos.has(numero)) continue;
    vistos.add(numero);
    filas.push({
      numero,
      tablero: nombres.get(String(x.tablero_id)) ?? String(x.tablero_id),
      estado: [x.estado, x.estado_asesores ? `asesores: ${x.estado_asesores}` : null].filter(Boolean).join(" · ") || "sin estado",
      nota: x.observaciones_asesores ?? null,
      repartidor: (x.courier ?? "").replace(/\s+/g, " ").trim() || null,
      fecha: x.actualizado_monday ? String(x.actualizado_monday).slice(0, 10) : null,
    });
  }
  for (const x of (casos ?? []) as Record<string, unknown>[]) {
    filas.push({
      numero: String(x.numero_pedido ?? x.nombre ?? "").trim() || "sin número",
      tablero: "Cambios y reembolsos",
      estado: [tipoPrincipal(Array.isArray(x.tipos) ? (x.tipos as string[]) : []), x.estado].filter(Boolean).join(" · "),
      nota: (x.motivo as string | null) ?? null,
      repartidor: null,
      fecha: x.creado_monday ? String(x.creado_monday).slice(0, 10) : null,
    });
  }
  return filas;
}
