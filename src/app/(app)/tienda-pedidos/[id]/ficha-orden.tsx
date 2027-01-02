"use client";

import { formatoFecha } from "@/lib/dia-panama";
import { useEffect, useState, useTransition, type ReactNode } from "react";
import Link from "next/link";
import { enlaceDeConciliado } from "@/lib/conciliacion/conciliado-con";
import { claseThLista, claseTdLista, Pastilla } from "@/components/panel/piezas-panel";
import { anilloFoco } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { Tooltip } from "@/components/ui/tooltip";
import type { EnvioDrop } from "@/lib/tienda/envio-drop";
import type { EstadoIcomfly } from "@/lib/tienda/estado-icomfly";
import { useMomento } from "@/components/ui/fecha-hora";
import { formatearFecha, formatearMoneda } from "@/lib/formato";
import { AdjuntoIcon, CheckIcon, CopiarIcon, EnvioIcon, HistorialIcon, InteligenciaIcon, MargenIcon, PersonaIcon, ProductoIcon, TareasIcon, ChatIcon, TelefonoIcon, TransferirIcon } from "@/lib/nav-icons";
import type { Asistente, Nivel } from "@/lib/tienda/asistente";
import { NOMBRE_FUENTE_COSTO } from "@/lib/tienda/costos";
import { situacionDeEntrega } from "@/lib/tienda/estado-entrega";
import { pasosDelPedido, type PasoPedido } from "@/lib/tienda/linea-tiempo";
import type { OrdenTienda } from "@/lib/tienda/orden-detalle";
import { casoAbierto, tipoPrincipal, type CasoPedido } from "@/lib/tienda/postventa-tienda";
import { esEtapa, nombreEtapa } from "@/lib/postventa/flujo";
import { etiquetasDe, zonaDeEtiquetas } from "@/lib/tienda/ordenes-finanzas";
import { NotasOrden } from "./notas-orden";
import { EtiquetasPedido } from "./etiquetas-pedido";
import { GestionPedido } from "./gestion-pedido";
import { useReleerPedido } from "./recargar-ficha";
import { NovedadServientrega } from "./novedad-servientrega";
import { CambiosProducto } from "./cambio-producto";
import { EditarDireccion } from "./editar-direccion";
import { DireccionCostaRica } from "@/components/tienda/direccion-drop";
import { PAIS_DE_DROP } from "@/lib/plataformas";
import { EditarNota } from "./editar-nota";
import { InfoProductos } from "./info-productos";
import { ActualizarPedido } from "./actualizar-pedido";
import { VerificarDevolucion } from "./verificar-devolucion";
import { ComprobantesPedido } from "./comprobantes-pedido";
import { PagoAnticipado } from "@/components/reporteria/pago-anticipado";
import { BotonAbrirSiscore } from "./abrir-siscore";
import { ActualizarRastreo } from "@/components/tienda/rastreo-cr";
import { esperaPago, PAIS_ADELANTADO } from "@/lib/tienda/pago-anticipado";
import { cerradoPorFinanzas, entregaManual, esperaLevantada, esperaLevantadaEnNotas, etiquetasFijas } from "@/lib/tienda/gestion-atc";
import { cambiarEtiquetasPedido } from "../etiquetas-actions";
import { ETIQUETA_CONFIRMADA, esConfirmada } from "@/lib/tienda/etiquetas-shopify";
import { LlamadasDelPedido } from "@/components/tienda/llamadas-pedido";
import { ChatLilibot } from "./chat-lilibot";
import { ChatsDeLaOrden } from "./chats-de-la-orden";
import { NumerosDelCliente } from "./numeros-del-cliente";
import { useChatsDelPedido } from "./usar-chats-del-pedido";

// La ficha de un pedido de tienda (13 nov 2026, pedido de Hernán: «como la ficha de pedido de la app de Jorge»): la línea de tiempo del pedido, las
// pestañas que llevan a cada parte, el chat de WhatsApp del cliente al lado y los botones de acción abajo. Todo sale de lo registrado (la orden, Monday,
// Servientrega, el CRM). Se escriben las notas del equipo y, desde el 19 nov 2026, con «Escribir en Shopify» encendido en la tienda, las etiquetas del
// pedido y «Confirmar pedido» (la etiqueta «Confirmada»), que van primero a Shopify. Los demás botones siguen apagados.

const SECCIONES = [
  { id: "asistente", titulo: "Asistente", corto: "Asistente", icono: InteligenciaIcon },
  { id: "cliente", titulo: "Cliente y dirección", corto: "Cliente", icono: PersonaIcon },
  // Las llamadas del cliente con Zadarma (19 dic 2026, pedido de Hernán: un acceso rápido al registro de llamadas). Solo en los países que llaman con Zadarma.
  { id: "llamadas", titulo: "Llamadas", corto: "Llamadas", icono: TelefonoIcon },
  { id: "productos", titulo: "Productos", corto: "Productos", icono: ProductoIcon },
  { id: "cambio", titulo: "Cambio de producto", corto: "Cambio", icono: TransferirIcon },
  { id: "info", titulo: "Sobre el producto", corto: "Info producto", icono: InteligenciaIcon },
  { id: "costos", titulo: "Ingresos y costos", corto: "Costos", icono: MargenIcon },
  { id: "entrega", titulo: "Entrega", corto: "Entrega", icono: EnvioIcon },
  { id: "postventa", titulo: "Cambios y reembolsos", corto: "Cambios", icono: TransferirIcon },
  { id: "notas", titulo: "Notas del equipo", corto: "Notas", icono: TareasIcon },
  { id: "comprobantes", titulo: "Comprobantes", corto: "Comprobantes", icono: AdjuntoIcon },
  { id: "historial", titulo: "Historial", corto: "Historial", icono: HistorialIcon },
] as const;

/** Los países donde se llama con Zadarma (la sección «Llamadas» de la ficha). */
const PAISES_CON_LLAMADAS = new Set(["CR", "PA"]);

const ACCIONES = ["Confirmar pedido", "Marcar preparado", "Marcar entregado", "Marcar pagado", "Cancelar pedido"];

const hora = (iso: string) => formatoFecha(iso, "es-PA", { hour: "2-digit", minute: "2-digit", timeZone: "America/Panama" });
const esMomento = (v: string) => /T\d{2}:\d{2}/.test(v);
/** El mediodía UTC (17:00) es el que se pone cuando solo se sabe el día (Monday, Servientrega): ahí no se muestra la hora. */
const soloDia = (v: string) => /T17:00:00(\.0+)?(Z|\+00(:00)?)$/.test(v);
/** Cómo pagó al recibir (14 nov 2026). */
const PAGO_ENTREGA: Record<string, string> = { efectivo: "Efectivo", yappy: "Yappy", transferencia: "Transferencia", tarjeta: "Tarjeta", otro: "Otro" };
const ETIQUETA_FASE: Record<string, string> = { por_confirmar: "Por confirmar", confirmada: "Confirmada", despachada: "Despachada", entregada: "Entregada", fallida: "Fallida", devuelta: "Devuelta", cancelada: "Cancelada" };
const ESTADO_OTRO_PEDIDO: Record<string, { etiqueta: string; tono: "exito" | "neutro" | "aviso" | "peligro" }> = {
  entregada: { etiqueta: "Entregado", tono: "exito" },
  en_transito: { etiqueta: "En camino", tono: "neutro" },
  preparada: { etiqueta: "Preparado", tono: "neutro" },
  pendiente: { etiqueta: "Pendiente", tono: "aviso" },
  devuelta: { etiqueta: "Devuelto", tono: "peligro" },
  cancelada: { etiqueta: "Cancelado", tono: "peligro" },
  no_gestionada: { etiqueta: "No gestionado", tono: "peligro" },
};

function Seccion({ id, titulo, icono: Icono, extra, children }: { id: string; titulo: string; icono: (typeof SECCIONES)[number]["icono"]; extra?: ReactNode; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-t`} className="flex min-w-0 scroll-mt-28 flex-col gap-3 border-b @2xl:scroll-mt-24 border-border px-5 py-4 last:border-b-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id={`${id}-t`} className="m-0 flex items-center gap-2 text-[15px] font-semibold">
          <span className="flex h-7 w-7 items-center justify-center rounded-md bg-primario-suave text-primario">
            <Icono className="h-4 w-4" aria-hidden="true" />
          </span>
          {titulo}
        </h3>
        {extra}
      </div>
      {children}
    </section>
  );
}

/** Un caso del tablero «CAMBIOS Y REEMBOLSOS» de Monday (14 nov 2026): qué se hizo, en qué estado está y el detalle que escribió el equipo. */
function CasoPostventa({ c, codigoPais }: { c: CasoPedido; codigoPais: string }) {
  const abierto = casoAbierto(c);
  const filas: [string, string | null][] = [
    ["Retirar", c.retirar],
    ["Enviar", c.enviar],
    ["Reembolso", c.reembolso !== null ? `${formatearMoneda(c.reembolso, codigoPais)}${c.reembolsoTexto && !/^\$?\s*[\d.,]+\s*\$?$/.test(c.reembolsoTexto) ? ` · ${c.reembolsoTexto}` : ""}` : c.reembolsoTexto],
    ["Penalización", c.penalizacion],
    ["Costo del envío", c.costoEnvio],
    ["Motivo", c.motivo],
    ["Observación", c.observacion],
    ["Última nota", c.ultimaNota],
  ];
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-border p-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <b>{c.tipos.length > 1 ? c.tipos.map((t) => tipoPrincipal([t])).join(" y ") : tipoPrincipal(c.tipos)}</b>
        {c.codigo && <span className="text-xs font-semibold text-muted-foreground">{c.codigo}</span>}
        <Pastilla tono={abierto ? "aviso" : "exito"}>{esEtapa(c.etapa) ? nombreEtapa(c.etapa) : (c.estado ?? (abierto ? "En proceso" : "Hecho"))}</Pastilla>
        {c.fecha && <span className="text-muted-foreground">{formatearFecha(c.fecha)}</span>}
        {c.itemId && (
          <Link href={`/despacho-ciudad/cambios?caso=${c.itemId}`} className="ml-auto text-xs font-medium text-primario underline-offset-2 hover:underline">
            Abrir
          </Link>
        )}
      </div>
      <dl className="m-0 flex flex-col gap-1">
        {filas
          .filter(([, v]) => v)
          .map(([e, v]) => (
            <div key={e} className="flex gap-3 text-xs">
              <dt className="w-28 shrink-0 text-muted-foreground">{e}</dt>
              <dd className="m-0 min-w-0 break-words">{v}</dd>
            </div>
          ))}
      </dl>
    </div>
  );
}

function Dato({ etiqueta, children }: { etiqueta: string; children: ReactNode }) {
  return (
    <div className="flex justify-between gap-3 text-sm">
      <dt className="shrink-0 text-muted-foreground">{etiqueta}</dt>
      <dd className="m-0 min-w-0 text-right break-words">{children}</dd>
    </div>
  );
}

function Caja({ titulo, valor, nota, fuerte = false }: { titulo: string; valor: string; nota?: string; fuerte?: boolean }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5 rounded-lg bg-muted/60 px-3 py-2">
      <span className="text-xs text-muted-foreground">{titulo}</span>
      <b className={`text-base tabular-nums ${fuerte ? "text-primario" : ""}`}>{valor}</b>
      {nota && (
        <span className="truncate text-[11px] text-muted-foreground" title={nota}>
          {nota}
        </span>
      )}
    </div>
  );
}

/** Una fila de «Cliente y dirección»: el nombre del dato, su campo y el valor (vacío se dice). */
function Campo({ etiqueta, campo, valor, enlace }: { etiqueta: string; campo: string; valor: string | null | undefined; enlace?: string }) {
  return (
    <div className="grid grid-cols-[minmax(0,11rem)_minmax(0,1fr)] border-b border-border last:border-b-0">
      <div className="flex flex-col justify-center bg-muted/40 px-3 py-2">
        <span className="text-[13px] font-medium">{etiqueta}</span>
        <span className="font-mono text-[11px] text-muted-foreground">{campo}</span>
      </div>
      <div className="flex min-w-0 items-center px-3 py-2 text-sm break-words">
        {valor ? (
          enlace ? (
            <a href={enlace} className="text-primario hover:underline">
              {valor}
            </a>
          ) : (
            valor
          )
        ) : (
          <span className="text-muted-foreground">Sin dato</span>
        )}
      </div>
    </div>
  );
}

/** La línea de tiempo: Entró → Confirmado → Despachado → Entregado (o Volvió / Cancelado) → Pagado. */
function LineaTiempo({ pasos }: { pasos: PasoPedido[] }) {
  const color = (t: PasoPedido["tono"]) =>
    t === "hecho" ? "bg-primario text-background" : t === "malo" ? "bg-destructive text-background" : t === "previo" ? "border-2 border-warning bg-warning-soft text-warning" : "border-2 border-border-control bg-card";
  return (
    <ol className="m-0 grid list-none grid-cols-5 gap-0 px-5 pt-4 pb-3" aria-label="Recorrido del pedido">
      {pasos.map((p, i) => (
        <li key={p.clave} className="relative flex min-w-0 flex-col items-center text-center">
          {i > 0 && <span aria-hidden="true" className={`absolute top-2.5 right-1/2 h-0.5 w-full ${pasos[i].tono === "pendiente" ? "bg-border" : pasos[i].tono === "malo" ? "bg-destructive" : pasos[i].tono === "previo" ? "bg-warning" : "bg-primario"}`} />}
          <span className={`relative z-10 flex h-5 w-5 items-center justify-center rounded-full ${color(p.tono)}`}>
            {p.tono === "hecho" ? <CheckIcon className="h-3 w-3" aria-hidden="true" /> : p.tono === "malo" ? <span className="text-[11px] leading-none font-bold">!</span> : p.tono === "previo" ? <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-warning" /> : null}
          </span>
          <span className={`mt-1.5 text-[13px] font-semibold ${p.tono === "malo" ? "text-destructive" : p.tono === "pendiente" ? "text-muted-foreground" : ""}`}>{p.etiqueta}</span>
          {p.fecha && (
            <span className="text-[11px] leading-tight text-muted-foreground">
              {formatearFecha(p.fecha.slice(0, 10))}
              {esMomento(p.fecha) && !soloDia(p.fecha) ? <> · {hora(p.fecha)}</> : null}
            </span>
          )}
          {p.nota && <span className={`line-clamp-2 text-[11px] leading-tight ${p.tono === "malo" ? "text-destructive" : "text-muted-foreground"}`}>{p.nota}</span>}
        </li>
      ))}
    </ol>
  );
}

const COLOR_NIVEL: Record<Nivel, string> = { bien: "bg-success", aviso: "bg-warning", mal: "bg-destructive", gris: "bg-border-control" };
const TEXTO_NIVEL: Record<Nivel, string> = { bien: "", aviso: "text-warning", mal: "text-destructive", gris: "text-muted-foreground" };

/** El asistente de confirmación: cuatro partes con lo registrado (riesgo y zona, dirección, transportadora, pedido y conversación). */
function AsistenteConfirmacion({ a }: { a: Asistente }) {
  return (
    <div className="flex flex-col gap-3">
      <div className="overflow-hidden rounded-lg border border-border">
        {a.partes.map((p, i) => (
          <div key={p.titulo} className="flex flex-col gap-1.5 border-b border-border px-4 py-3 last:border-b-0">
            <div className="flex items-center gap-2">
              <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full ${COLOR_NIVEL[p.nivel]}`} />
              <span className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                {i + 1} · {p.titulo}
              </span>
              {i === 0 && <Pastilla tono={a.riesgo === "alto" ? "peligro" : a.riesgo === "medio" ? "aviso" : "exito"}>Riesgo {a.riesgo}</Pastilla>}
            </div>
            <ul className="m-0 flex list-none flex-col gap-1 p-0 pl-4">
              {p.lineas.map((l, j) => (
                <li key={j} className={`flex gap-2 text-sm ${TEXTO_NIVEL[l.nivel]}`}>
                  <span aria-hidden="true" className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${COLOR_NIVEL[l.nivel]}`} />
                  <span>{l.texto}</span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <p className="m-0 text-sm font-medium">{a.resumen}</p>
      <p className="m-0 text-[11px] text-muted-foreground">Reglas sobre lo registrado: pedidos de la tienda (últimos 6 meses), Monday, Servientrega, etiquetas de Shopify y el chat del CRM.</p>
    </div>
  );
}

/** El chat del cliente en el CRM (solo lectura): los últimos mensajes y el enlace a la Bandeja. Desde el 13 nov 2026 es el respaldo: si la tienda está conectada a iComfly, la ficha muestra su chat (`ChatTienda`). */
function ChatCliente({ orden }: { orden: OrdenTienda }) {
  const momento = useMomento();
  const w = orden.whatsapp;
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
        <span className="flex items-center gap-2 text-sm font-semibold">
          <ChatIcon className="h-4 w-4 text-primario" aria-hidden="true" />
          WhatsApp{w?.nombre ? ` · ${w.nombre}` : ""}
        </span>
        {w && (
          <a href={`/crm-dropshippers/bandeja?abrir=${w.conversacionId}`} className="text-xs font-medium text-primario hover:underline">
            Abrir en la Bandeja
          </a>
        )}
      </div>
      {!w || !w.mensajes.length ? (
        <p className="m-0 flex flex-1 items-center justify-center px-6 py-10 text-center text-sm text-muted-foreground">Este cliente todavía no ha escrito por WhatsApp a ningún número del sistema.</p>
      ) : (
        <ol className="m-0 flex min-h-0 flex-1 list-none flex-col gap-2 overflow-y-auto bg-muted/30 p-3">
          {w.mensajes.map((m) => (
            <li key={m.id} className={`max-w-[85%] rounded-xl px-3 py-2 text-sm ${m.entrante ? "self-start bg-card" : "self-end bg-primario-suave"}`}>
              <p className="m-0 break-words whitespace-pre-wrap">{m.texto || <span className="text-muted-foreground">({m.tipo ?? "adjunto"})</span>}</p>
              <span className="mt-0.5 block text-right text-[10px] text-muted-foreground">
                {!m.entrante && m.autor ? `${m.autor} · ` : ""}
                {momento(m.momento)}
              </span>
            </li>
          ))}
        </ol>
      )}
      <p className="m-0 border-t border-border px-4 py-2 text-[11px] text-muted-foreground">Solo lectura: se responde desde la Bandeja del CRM.</p>
    </div>
  );
}

/**
 * Costa Rica (16 dic 2026): lo que Drop cargó en Shopify del envío del pedido (transportadora, guía y estado) y lo que iComfly sabe del pedido (donde queda lo que marca Drop:
 * entregado, estado de la guía, distrito), en vez de Monday o SISCORE. Si iComfly lo da por entregado y Shopify todavía no, lo avisa: la coordinadora lo pasa a mano.
 */
function EnvioDropBloque({ envio, motivo, icomfly, icomflyMotivo, rastreo }: { envio: EnvioDrop | null; motivo: string | null; icomfly: EstadoIcomfly | null; icomflyMotivo: string | null; /** El rastreo en la página de la transportadora (19 dic 2026). */ rastreo?: { ordenId: string; guia: string | null; transportadora: string | null; puedeEscribir: boolean } }) {
  const momento = useMomento();
  const tono = (s: EnvioDrop["situacion"]) => (s === "entregado" ? "exito" : s === "fallido" ? "peligro" : s === "en_camino" ? "aviso" : "neutro");
  const faltaEnShopify = !!icomfly?.entregado && envio?.situacion !== "entregado";
  return (
    <div className="flex flex-col gap-2">
      {envio ? (
        <div className="flex flex-col gap-2 rounded-lg border border-border p-3">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <b>{envio.transportadora ?? "Transportadora sin nombre"}</b>
            <Pastilla tono={tono(envio.situacion)}>{envio.estado}</Pastilla>
            <span className="text-xs text-muted-foreground">en Shopify</span>
            {envio.fecha && <span className="text-muted-foreground">{formatearFecha(envio.fecha.slice(0, 10))}</span>}
            {envio.url && (
              <a href={envio.url} target="_blank" rel="noopener noreferrer" className="ml-auto text-xs font-medium text-primario underline-offset-2 hover:underline">
                Rastrear la guía<span className="sr-only"> (se abre en una pestaña nueva)</span>
              </a>
            )}
          </div>
          {envio.guia && <span className="text-xs text-muted-foreground">Guía {envio.guia}</span>}
          {envio.envios > 1 && <span className="text-xs text-warning">Este pedido tiene {envio.envios} envíos: se muestra el más nuevo.</span>}
        </div>
      ) : (
        <p className="m-0 text-sm text-muted-foreground">{motivo ?? "Drop todavía no ha cargado la guía de este pedido en Shopify."}</p>
      )}
      {/* Lo que dice la página de rastreo de la transportadora (Wyn, Moovin, Puerta a Puerta), leído con la extensión: llega antes que a Drop (19 dic 2026). */}
      {rastreo && (rastreo.guia || envio?.guia || icomfly?.guia) && (
        <ActualizarRastreo ordenId={rastreo.ordenId} guia={rastreo.guia ?? envio?.guia ?? icomfly?.guia ?? null} transportadora={rastreo.transportadora ?? envio?.transportadora ?? icomfly?.transportadora ?? null} puedeEscribir={rastreo.puedeEscribir} />
      )}
      {icomfly ? (
        <div className="flex flex-col gap-2 rounded-lg border border-border p-3">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <b>iComfly</b>
            <Pastilla tono={icomfly.entregado ? "exito" : icomfly.cancelado ? "peligro" : "neutro"}>{icomfly.estado ?? "Sin estado"}</Pastilla>
            {icomfly.guiaEstado && <Pastilla tono={icomfly.entregado ? "exito" : "aviso"}>Guía: {icomfly.guiaEstado}</Pastilla>}
            {icomfly.transportadora && <span className="text-muted-foreground">{icomfly.transportadora}</span>}
          </div>
          {icomfly.guia && !envio?.guia && <span className="text-xs text-muted-foreground">Guía {icomfly.guia}</span>}
          {(icomfly.distrito || icomfly.ciudad) && (
            <span className="text-xs text-muted-foreground">
              Destino en Drop: {[icomfly.departamento, icomfly.ciudad, icomfly.distrito].filter(Boolean).join(" · ")}
              {!icomfly.distrito && " · sin distrito"}
            </span>
          )}
          {icomfly.recaudo && (
            <span className="text-xs text-muted-foreground">{icomfly.recaudo === "con_recaudo" ? "Contra entrega" : icomfly.recaudo.replace(/_/g, " ")}{icomfly.valorARecaudar ? ` · cobrar ${icomfly.valorARecaudar.toLocaleString("es-CR")}` : ""}</span>
          )}
          {icomfly.cancelado && icomfly.motivoCancelacion && <span className="text-xs text-muted-foreground">Motivo de la cancelación: {icomfly.motivoCancelacion}</span>}
          {faltaEnShopify && (
            <p role="alert" className="m-0 rounded-md border border-warning/50 px-2.5 py-1.5 text-xs text-warning">
              iComfly (Drop) lo tiene entregado y en Shopify todavía no: la coordinadora logística lo marca «Entregado» allá (con acreditado, también queda pagado).
            </p>
          )}
          {icomfly.linea.length > 0 && (
            <details className="text-sm">
              <summary className="cursor-pointer text-xs font-medium text-primario">Ver lo que pasó con el pedido ({icomfly.linea.length})</summary>
              <ol className="m-0 mt-2 flex list-none flex-col gap-1 p-0">
                {icomfly.linea.map((e, i) => (
                  <li key={i} className="flex gap-3 text-xs">
                    <span className="w-28 shrink-0 text-muted-foreground tabular-nums">{e.fecha ? momento(e.fecha) : ""}</span>
                    <span>{e.evento}</span>
                  </li>
                ))}
              </ol>
            </details>
          )}
        </div>
      ) : (
        icomflyMotivo && <p className="m-0 text-xs text-muted-foreground">{icomflyMotivo}</p>
      )}
    </div>
  );
}

export function FichaOrdenTienda({ orden, codigoPais, puedeEscribir, chatInicial = null }: { orden: OrdenTienda; codigoPais: string; puedeEscribir: boolean; chatInicial?: number | null }) {
  const momento = useMomento();
  const { mostrarToast } = useToast();
  const { o, lineas, cliente, anteriores, otrosPedidos, entrega, avisoGuiaAnterior: guiaAnterior } = orden;
  const sit = entrega ? situacionDeEntrega({ ...entrega, asesores: null, novedad: !!entrega.visitas }) : null;
  const deShopify = o.origen === "shopify";
  const entregados = anteriores.filter((e) => e === "entregada").length;
  const devueltos = anteriores.filter((e) => e === "devuelta").length;
  const dinero = (n: number | null | undefined) => (n === null || n === undefined ? "—" : formatearMoneda(Number(n), codigoPais));
  const releer = useReleerPedido();
  // Los números por los que se escribió el pedido: los usan el chat de la derecha y «Cliente y dirección» (22 dic 2026).
  const { chats: chatsDelPedido, recargar: recargarChats } = useChatsDelPedido(orden.id, chatInicial);
  // Pulsar un número de «Cliente y dirección» abre su chat a la derecha, aunque esté quitado de arriba (`vez` distingue dos pulsaciones seguidas del mismo).
  const [abrirChat, setAbrirChat] = useState<{ conversacion: number; vez: number } | null>(null);
  // Las etiquetas se cambian en Shopify desde aquí (19 nov 2026): lo que vuelve de Shopify es lo que se muestra.
  const [etiquetas, setEtiquetas] = useState(() => etiquetasDe(o.etiquetas));
  // Si el pedido se vuelve a leer y sus etiquetas cambiaron (Shopify, otra persona), mandan las nuevas.
  const [etiquetasLeidas, setEtiquetasLeidas] = useState(o.etiquetas);
  if (o.etiquetas !== etiquetasLeidas) {
    setEtiquetasLeidas(o.etiquetas);
    setEtiquetas(etiquetasDe(o.etiquetas));
  }
  const [cambiando, startCambio] = useTransition();
  const zona = zonaDeEtiquetas(etiquetas.join(", "));
  const esc = orden.escritura;
  const enEsperaDePago = esperaPago({ estado_pago: o.estado_pago, pago_anticipado_en: orden.pagoAdelantado?.en, acreditado_en: orden.pagoAdelantado?.acreditadoEn, etiquetas });
  const confirmada = esConfirmada(etiquetas);
  // Con el manual ATC (24 nov 2026) la gestión va por los botones de «Gestión»: abajo no sale el «Confirmar pedido» de antes. A mano se puede poner y
  // quitar cualquier etiqueta (3 dic 2026).
  const conGestionAtc = esc.activa && deShopify && (puedeEscribir || !!esc.finanzas);
  /** Un paso del pedido que ya entró: las etiquetas nuevas, el aviso y la ficha releída. */
  const alHecho = (r: { etiquetas: string[]; texto: string; aviso?: string }) => {
    setEtiquetas(r.etiquetas);
    mostrarToast(r.aviso ?? r.texto, r.aviso ? "destructive" : undefined);
    return releer();
  };
  function cambiarEtiquetas(agregar: string[], quitar: string[], hecho: string) {
    startCambio(async () => {
      const r = await cambiarEtiquetasPedido(orden.id, agregar, quitar);
      if ("error" in r) {
        mostrarToast(r.error, "destructive");
        return;
      }
      setEtiquetas(r.etiquetas);
      mostrarToast(r.aviso ?? hecho, r.aviso ? "destructive" : undefined);
      await releer();
    });
  }
  const pasos = pasosDelPedido({ ...o, espera_pago: enEsperaDePago }, entrega ? { fuente: entrega.fuente, grupo: entrega.grupo, fecha: entrega.fecha, repartidor: entrega.repartidor, causa: entrega.causa } : null, !!orden.pagoPrevio);
  const c = orden.cuentas;
  const telefono = cliente?.telefono ?? null;
  const cambiosActivos = (orden.cambios ?? []).filter((c) => c.estadoBase !== "cancelado");

  const ir = (id: string) => document.getElementById(`${id}-${orden.id}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  // El aviso de un pago por adelantado abre la ficha en su comprobante (`?ver=comprobantes`, 30 dic 2026).
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("ver") !== "comprobantes") return;
    const t = setTimeout(() => document.getElementById(`comprobantes-${orden.id}`)?.scrollIntoView({ block: "start" }), 300);
    return () => clearTimeout(t);
  }, [orden.id]);
  async function copiarDatos() {
    const texto = [cliente?.nombre, telefono, [cliente?.corregimiento, zona].filter(Boolean).join(", "), cliente?.direccion, cliente?.notas].filter(Boolean).join("\n");
    try {
      await navigator.clipboard.writeText(texto);
      mostrarToast("Datos del cliente copiados");
    } catch {
      mostrarToast("No se pudieron copiar los datos", "destructive");
    }
  }
  const sid = (id: string) => `${id}-${orden.id}`;
  const S = (id: (typeof SECCIONES)[number]["id"]) => SECCIONES.find((x) => x.id === id)!;
  // Costa Rica (16 dic 2026): los cambios y reembolsos se manejan por el grupo de WhatsApp con Drop, no por el tablero de Monday: sin casos, la sección no se dibuja.
  const sinPostventaDeMonday = !!orden.esDrop && !orden.postventa.length;

  return (
    <div className="@container flex min-h-0 flex-1 flex-col">
      {/* Con el chat a la derecha (13 nov 2026, pedido de Hernán: «el chat tiene que quedar estático»), solo se desplaza la columna de la ficha; el chat ocupa
          todo el alto y no se mueve. En una ficha angosta (celular) se desplaza todo junto y el chat baja al final. */}
      <div className="grid min-h-0 flex-1 grid-cols-1 @2xl:grid-cols-[minmax(0,1fr)_minmax(16rem,20rem)] @2xl:grid-rows-[minmax(0,1fr)] @5xl:grid-cols-[minmax(0,1fr)_minmax(18rem,24rem)]">
        <div className="flex min-w-0 flex-col @2xl:min-h-0 @2xl:overflow-y-auto">
          <LineaTiempo pasos={pasos} />
          {/* La novedad de Servientrega (1 dic 2026): en rojo hasta que la asesora la gestiona. */}
          {orden.novedadServientrega && <NovedadServientrega ordenId={orden.id} novedad={orden.novedadServientrega} puedeEscribir={puedeEscribir && !esc.soloFinanzas} />}
          {/* Un botón por cada parte de la ficha (como en la app de Jorge): se quedan arriba al desplazarse. `shrink-0`: sin él, la columna con altura fija
              los aplastaba a cero y no se veían (1 dic 2026). En una ficha ancha van todos a la vista (en dos filas si hace falta). */}
          <nav aria-label="Partes del pedido" className="sticky top-[var(--alto-cabecera,0px)] z-[5] flex shrink-0 gap-1.5 overflow-x-auto border-y @2xl:top-0 @2xl:flex-wrap border-border bg-card px-5 py-2">
            {SECCIONES.filter((s) => (s.id !== "costos" || c) && (s.id !== "asistente" || orden.asistente) && (s.id !== "comprobantes" || deShopify) && (s.id !== "postventa" || !sinPostventaDeMonday) && (s.id !== "cambio" || (orden.cambios?.length ?? 0) > 0) && (s.id !== "llamadas" || PAISES_CON_LLAMADAS.has(codigoPais))).map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => ir(s.id)}
                aria-label={`Ir a ${s.titulo}`}
                className={`flex min-h-8 shrink-0 items-center gap-1.5 rounded-md border border-primario/30 bg-card px-2.5 text-xs font-semibold whitespace-nowrap text-primario hover:bg-primario-suave ${anilloFoco}`}
              >
                <s.icono className="h-3.5 w-3.5" aria-hidden="true" />
                {s.corto}
              </button>
            ))}
            {/* Cuántos pedidos tiene el cliente, a la vista desde que se abre la ficha (5 dic 2026, las asesoras): lleva a la lista de «Cliente y dirección». */}
            {anteriores.length > 0 && (
              <button
                type="button"
                onClick={() => ir("cliente")}
                title="Ver los otros pedidos del cliente"
                className={`flex min-h-8 shrink-0 items-center gap-1.5 rounded-md bg-primario-suave px-2.5 text-xs font-semibold whitespace-nowrap text-primario hover:bg-primario/15 ${anilloFoco}`}
              >
                <PersonaIcon className="h-3.5 w-3.5" aria-hidden="true" />
                {anteriores.length + 1} pedidos · {entregados} {entregados === 1 ? "entregado" : "entregados"}
              </button>
            )}
          </nav>

          {(etiquetas.length > 0 || esc.activa) && (
            <EtiquetasPedido ordenId={orden.id} etiquetas={etiquetas} sugeridas={esc.sugeridas} fijas={etiquetasFijas(!!esc.finanzas, o.estado_pago ?? null, !!orden.pagoAdelantado?.en)} activa={esc.activa && !esc.soloFinanzas} motivo={esc.motivo} pendiente={cambiando} estadoEntrega={o.estado_entrega ?? null} onCambiar={cambiarEtiquetas} />
          )}

          {orden.asistente && (
            <Seccion id={sid("asistente")} titulo="Asistente de confirmación" icono={S("asistente").icono}>
              <AsistenteConfirmacion a={orden.asistente} />
            </Seccion>
          )}

          {!deShopify && (
            <p role="note" className="m-0 mx-5 mt-4 rounded-lg border border-primario/30 bg-primario-suave px-4 py-3 text-sm">
              Esta orden viene de Finanzas{o.origen ? ` (${o.origen})` : ""}: es lo que dice el Excel de gestión, que solo trae el día, no la hora.
            </p>
          )}

          <Seccion
            id={sid("cliente")}
            titulo={S("cliente").titulo}
            icono={S("cliente").icono}
            extra={
              <button type="button" onClick={copiarDatos} className={`flex items-center gap-1.5 rounded-md border border-border bg-card px-2.5 py-1.5 text-xs font-medium hover:bg-muted ${anilloFoco}`}>
                <CopiarIcon className="h-3.5 w-3.5" aria-hidden="true" />
                Copiar datos
              </button>
            }
          >
            <div className="overflow-hidden rounded-lg border border-border">
              <Campo etiqueta="Nombre completo" campo="name" valor={cliente?.nombre} />
              <Campo etiqueta="WhatsApp" campo="phone" valor={telefono} enlace={telefono ? `tel:${telefono.replace(/[^\d+]/g, "")}` : undefined} />
              <NumerosDelCliente
                ordenId={orden.id}
                chats={chatsDelPedido}
                puedeEscribir={puedeEscribir}
                recargar={recargarChats}
                alAbrir={(conversacion) => {
                  setAbrirChat({ conversacion, vez: Date.now() });
                  // Con el chat debajo (pantalla angosta) hay que bajar hasta él.
                  document.getElementById(`chat-${orden.id}`)?.scrollIntoView({ behavior: "smooth", block: "nearest" });
                }}
              />
              <Campo etiqueta="Zona" campo="tags" valor={zona} />
              {codigoPais === PAIS_DE_DROP && cliente?.provincia ? <Campo etiqueta="Provincia" campo="province" valor={cliente.provincia} /> : null}
              <Campo etiqueta={codigoPais === PAIS_DE_DROP ? "Cantón" : "Corregimiento"} campo="city" valor={cliente?.corregimiento} />
              {codigoPais === PAIS_DE_DROP && orden.icomfly?.distrito ? <Campo etiqueta="Distrito (iComfly)" campo="district" valor={orden.icomfly.distrito} /> : null}
              <Campo etiqueta="Dirección exacta" campo="address1" valor={cliente?.direccion} />
              <Campo etiqueta="Nota del cliente" campo="note" valor={cliente?.notas} />
            </div>

            {/* La asesora corrige la dirección que el bot no entendió (26 nov 2026): se cambia en Shopify. */}
            {/* Costa Rica (19 dic 2026): provincia, cantón y distrito de la lista de Drop; se cambia en Shopify e iComfly y queda pendiente en Drop («Actualizar en Drop»). */}
            {codigoPais === PAIS_DE_DROP && (
              <DireccionCostaRica
                key={`${cliente?.direccion ?? ""}|${cliente?.corregimiento ?? ""}|${cliente?.provincia ?? ""}`}
                ordenId={orden.id}
                provincia={cliente?.provincia ?? null}
                canton={cliente?.corregimiento ?? null}
                distrito={orden.icomfly?.distrito ?? null}
                direccion={cliente?.direccion ?? null}
                puedeEditar={conGestionAtc && puedeEscribir && !esc.soloFinanzas && o.estado_entrega !== "entregada"}
              />
            )}
            {codigoPais !== PAIS_DE_DROP && conGestionAtc && puedeEscribir && !esc.soloFinanzas && o.estado_entrega !== "entregada" && (
              <div className="flex">
                <EditarDireccion key={`${cliente?.direccion ?? ""}|${cliente?.corregimiento ?? ""}`} ordenId={orden.id} direccion={cliente?.direccion ?? null} corregimiento={cliente?.corregimiento ?? null} />
              </div>
            )}
            {/* La nota de Shopify también se corrige desde aquí (14 dic 2026), en cualquier estado del pedido: corregir una nota no mueve nada. */}
            {conGestionAtc && puedeEscribir && !esc.soloFinanzas && (
              <div className="flex">
                <EditarNota ordenId={orden.id} />
              </div>
            )}
            <div className="flex flex-col gap-2">
              {guiaAnterior && (
                <div role="note" className="flex flex-col gap-1 rounded-lg border border-warning bg-warning-soft px-2.5 py-2 text-xs">
                  <p className="m-0 font-semibold text-warning">Este pedido todavía no tiene guía</p>
                  <p className="m-0 text-foreground">El cliente tiene guías de otros pedidos: ninguna es de este. Si pregunta por su envío, no le des ninguna de ellas.</p>
                  <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
                    {guiaAnterior.guias.map((g) => (
                      <li key={g.guia} className="text-muted-foreground">
                        <span className="font-mono text-foreground">{g.guia}</span> ·{" "}
                        {g.pedido ? (
                          <Link href={`/tienda-pedidos/${g.ordenId}`} className={`font-semibold text-primario hover:underline ${anilloFoco}`}>
                            {g.pedido}
                          </Link>
                        ) : (
                          "otro pedido"
                        )}{" "}
                        · {g.situacion}
                      </li>
                    ))}
                    {guiaAnterior.mas > 0 && <li className="text-muted-foreground">y {guiaAnterior.mas} más</li>}
                  </ul>
                </div>
              )}
              <p className="m-0 text-sm">
                <span className="text-muted-foreground">Pedidos anteriores del cliente: </span>
                {anteriores.length ? `${anteriores.length} · ${entregados} ${entregados === 1 ? "entregado" : "entregados"}${devueltos ? ` · ${devueltos} ${devueltos === 1 ? "devuelto" : "devueltos"}` : ""}` : "ninguno"}
              </p>
              {otrosPedidos.length > 0 && (() => {
                const renderFila = (op: (typeof otrosPedidos)[number]) => {
                  const est = op.estadoEntrega ? ESTADO_OTRO_PEDIDO[op.estadoEntrega] : null;
                  return (
                    <li key={op.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/30 px-2.5 py-1.5 text-xs">
                      <div className="flex min-w-0 flex-wrap items-center gap-2">
                        <Link href={`/tienda-pedidos/${op.id}`} className={`font-semibold text-primario hover:underline ${anilloFoco}`}>
                          {op.numero || "Sin número"}
                        </Link>
                        {op.tienda && <span className="text-muted-foreground">{op.tienda}</span>}
                        {op.fecha && <span className="text-muted-foreground tabular-nums">{formatearFecha(op.fecha)}</span>}
                      </div>
                      <div className="flex items-center gap-2">
                        {est ? <Pastilla tono={est.tono}>{est.etiqueta}</Pastilla> : op.estadoEntrega ? <Pastilla>{op.estadoEntrega}</Pastilla> : null}
                        <span className="font-medium text-foreground tabular-nums">{dinero(op.total)}</span>
                      </div>
                    </li>
                  );
                };
                return (
                  <div className="flex flex-col gap-1.5">
                    <ul className="m-0 flex list-none flex-col gap-1 p-0">{otrosPedidos.slice(0, 3).map(renderFila)}</ul>
                    {otrosPedidos.length > 3 && (
                      <details className="text-xs">
                        <summary className={`cursor-pointer select-none font-medium text-primario hover:underline ${anilloFoco}`}>
                          Ver los {otrosPedidos.length} pedidos del cliente
                        </summary>
                        <ul className="m-0 mt-1.5 flex list-none flex-col gap-1 p-0">{otrosPedidos.slice(3).map(renderFila)}</ul>
                      </details>
                    )}
                  </div>
                );
              })()}
            </div>
          </Seccion>

          {/* Llamar al cliente y sus llamadas (19 dic 2026, pedido de Hernán): las del sistema y las del teléfono web de Zadarma a este número. */}
          {PAISES_CON_LLAMADAS.has(codigoPais) && (
            <Seccion id={sid("llamadas")} titulo={S("llamadas").titulo} icono={S("llamadas").icono}>
              <LlamadasDelPedido ordenId={orden.id} enSeccion />
            </Seccion>
          )}

          <Seccion id={sid("productos")} titulo={S("productos").titulo} icono={S("productos").icono} extra={<span className="text-xs text-muted-foreground">{lineas.reduce((t, l) => t + (Number(l.cantidad) || 0), 0)} unidades</span>}>
            <div className="overflow-x-auto">
              <table className="w-full table-fixed border-collapse">
                <thead>
                  <tr>
                    <th scope="col" className={claseThLista}>
                      En el pedido
                    </th>
                    <th scope="col" className={claseThLista}>
                      Producto nuestro
                    </th>
                    <th scope="col" className={`${claseThLista} w-14 text-right`}>
                      Cant.
                    </th>
                    <th scope="col" className={`${claseThLista} w-24 text-right`}>
                      Precio
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {lineas.map((l) => {
                    // Un cambio de producto (2 dic 2026): la línea queda en el historial, tachada si se cambió por otro.
                    const cambio = cambiosActivos.find((c) => c.linea === l.linea);
                    return (
                    <tr key={l.linea}>
                      <td className={`${claseTdLista} !whitespace-normal break-words`}>
                        <span className={cambio && cambio.tipo !== "mismo" ? "text-muted-foreground line-through" : undefined}>{l.producto ?? "(sin nombre)"}</span>
                        {l.es_servicio ? <span className="text-muted-foreground"> · servicio</span> : null}
                        {cambio && (
                          <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                            <Pastilla>{cambio.tipo === "mismo" ? "Reenvío" : "Cambiado"}</Pastilla>
                            {cambio.tipo === "mismo" ? `se reenvía en ${cambio.numero}` : `por ${cambio.nuevo} (${cambio.numero}) · queda en el historial`}
                          </span>
                        )}
                      </td>
                      <td className={`${claseTdLista} !whitespace-normal break-words`}>
                        {l.skus_maestros ? (
                          <span>
                            {l.skus_maestros.nombre} <span className="font-mono text-xs text-muted-foreground">{l.skus_maestros.codigo}</span>
                          </span>
                        ) : (
                          <span className="text-muted-foreground">Sin vincular</span>
                        )}
                      </td>
                      <td className={`${claseTdLista} text-right tabular-nums`}>{l.cantidad ?? "—"}</td>
                      <td className={`${claseTdLista} text-right tabular-nums`}>{dinero(l.precio_lista ?? l.precio)}</td>
                    </tr>
                    );
                  })}
                  {cambiosActivos
                    .filter((c) => c.tipo !== "mismo")
                    .map((c) => (
                      <tr key={c.id}>
                        <td className={`${claseTdLista} !whitespace-normal break-words`}>
                          {c.nuevo}
                          <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                            <Pastilla>Producto vendido</Pastilla>
                            por cambio ({c.numero})
                          </span>
                        </td>
                        <td className={claseTdLista} />
                        <td className={`${claseTdLista} text-right tabular-nums`}>{c.nuevoCantidad}</td>
                        <td className={`${claseTdLista} text-right tabular-nums`}>{c.precio !== null ? dinero(c.precio) : "—"}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
            <dl className="m-0 ml-auto flex w-full max-w-xs flex-col gap-1.5">
              <Dato etiqueta="Subtotal">{dinero(orden.subtotalLista ?? o.subtotal)}</Dato>
              <Dato etiqueta="Descuentos">{dinero(o.descuento)}</Dato>
              <Dato etiqueta="Envío cobrado">{dinero(o.envio)}</Dato>
              <Dato etiqueta="Total">
                <b>{dinero(o.total)}</b>
              </Dato>
              {(o.forma_pago_texto || o.metodo_pago) && <Dato etiqueta="Forma de pago">{o.forma_pago_texto ?? o.metodo_pago}</Dato>}
              {o.estado_pago && <Dato etiqueta="Pago en Shopify">{/^paid$/i.test(o.estado_pago) ? "Pagado" : /^pending$/i.test(o.estado_pago) ? "Pendiente" : o.estado_pago}</Dato>}
              {orden.pagoPrevio && (enEsperaDePago || !cerradoPorFinanzas(etiquetas, o.estado_pago ?? null)) && (
                <Dato etiqueta="Pago previo">
                  Por confirmar <span className="text-xs text-muted-foreground">({orden.pagoPrevio})</span>
                </Dato>
              )}
              {o.forma_pago_entrega && <Dato etiqueta="Pagó con">{PAGO_ENTREGA[o.forma_pago_entrega] ?? o.forma_pago_entrega} <span className="text-xs text-muted-foreground">(repartidor, Monday)</span></Dato>}
              {Number(o.cod_esperado ?? 0) > 0 && <Dato etiqueta="Contra entrega">{o.cod_cobrado !== null && o.cod_cobrado !== undefined ? `cobrado ${dinero(o.cod_cobrado)}` : `por cobrar ${dinero(o.cod_esperado)}`}</Dato>}
            </dl>
          </Seccion>

          {/* «Generar cambio» pasó a la plantilla única de Cambios y reembolsos (28 dic 2026): aquí quedan solo los que ya se generaron. */}
          {(orden.cambios?.length ?? 0) > 0 && (
          <Seccion id={sid("cambio")} titulo={S("cambio").titulo} icono={S("cambio").icono} extra={<span className="text-xs text-muted-foreground">el pedido de Shopify no se toca</span>}>
            <CambiosProducto ordenId={orden.id} numero={o.numero ?? ""} cambios={orden.cambios ?? []} puedeGenerar={false} entregado={o.estado_entrega === "entregada" || o.fase === "entregada"} />
          </Seccion>
          )}

          <Seccion id={sid("info")} titulo={S("info").titulo} icono={S("info").icono} extra={<span className="text-xs text-muted-foreground">armado con IA de lo que dicen las tiendas</span>}>
            <InfoProductos key={orden.id} ordenId={orden.id} puedeEscribir={puedeEscribir && !esc.soloFinanzas} />
          </Seccion>

          {c && (
          <Seccion id={sid("costos")} titulo={S("costos").titulo} icono={S("costos").icono}>
            <div className="grid grid-cols-2 gap-2 @xl:grid-cols-3">
              <Caja titulo="Venta" valor={dinero(c.venta)} />
              <Caja
                titulo="Costo del producto"
                valor={c.costoProductos > 0 || c.lineasSinCosto === 0 ? dinero(c.costoProductos) : "—"}
                nota={c.lineasSinCosto ? `${c.lineasSinCosto} ${c.lineasSinCosto === 1 ? "producto sin costo" : "productos sin costo"}: falta vincular o costear` : c.fuentes.map((f) => NOMBRE_FUENTE_COSTO[f]).join(" y ") || undefined}
              />
              <Caja titulo="Fulfillment" valor={c.fulfillment === null ? "—" : dinero(c.fulfillment)} nota={c.fulfillment === null ? "sin tarifa de la tienda" : undefined} />
              <Caja titulo="Flete" valor={c.flete === null ? "—" : dinero(c.flete)} nota={c.flete === null ? "cuando tenga guía" : undefined} />
              <Caja
                titulo="Margen"
                valor={c.margen === null ? "—" : dinero(c.margen)}
                nota={c.margenPct === null ? undefined : `${c.margenPct.toLocaleString("es-PA")} % de la venta${c.lineasSinCosto || c.fulfillment === null || c.flete === null ? " · con lo que se sabe" : ""}`}
                fuerte
              />
            </div>
          </Seccion>
          )}

          <Seccion id={sid("entrega")} titulo={S("entrega").titulo} icono={S("entrega").icono} extra={orden.esDrop ? <span className="text-xs text-muted-foreground">Drop · la transportadora la elige Drop</span> : zona ? <span className="text-xs text-muted-foreground">{zona === "Interior" ? "Interior · por transportadora" : "Ciudad · repartidor"}</span> : undefined}>
            {!orden.esDrop && <ActualizarPedido key={orden.id} ordenId={orden.id} entrega={entrega} interior={zona === "Interior"} puedeEscribir={puedeEscribir && !esc.soloFinanzas} />}
            {orden.esDrop ? (
              <EnvioDropBloque envio={orden.envioDrop ?? null} motivo={orden.envioDropMotivo ?? null} icomfly={orden.icomfly ?? null} icomflyMotivo={orden.icomflyMotivo ?? null} rastreo={{ ordenId: orden.id, guia: o.guia ?? null, transportadora: o.transportista ?? null, puedeEscribir: puedeEscribir && !esc.soloFinanzas }} />
            ) : entrega ? (
              <div className="flex flex-col gap-2 rounded-lg border border-border p-3">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <b>{entrega.fuente === "siscore" ? `Servientrega · guía ${entrega.guia}` : `Monday${entrega.repartidor ? ` · ${entrega.repartidor}` : ""}`}</b>
                  <Pastilla tono={sit?.situacion === "entregado" ? "exito" : sit?.situacion === "rechazado" || sit?.situacion === "devuelto" ? "peligro" : sit?.gestion ? "aviso" : "neutro"}>{entrega.estado ?? entrega.grupo}</Pastilla>
                  {sit?.gestion && <span className="text-xs font-medium text-warning">{sit?.etiqueta}</span>}
                  {entrega.fecha && <span className="text-muted-foreground">{formatearFecha(entrega.fecha)}</span>}
                  {entrega.fuente === "siscore" && entrega.guia && (
                    <span className="ml-auto">
                      <BotonAbrirSiscore guia={entrega.guia} variante="entrega" />
                    </span>
                  )}
                </div>
                {(o.estado_entrega === "entregada" || o.fase === "entregada") && sit?.situacion !== "entregado" && (
                  <p role="alert" className="m-0 rounded-md border border-destructive/40 px-2.5 py-1.5 text-xs text-destructive">
                    El sistema lo tiene entregado pero {entrega.fuente === "siscore" ? "Servientrega" : "Monday"} dice «{entrega.estado ?? entrega.grupo}»
                    {sit?.situacion === "con_delivery" ? " (RECOLECTADO es que el delivery ya tiene el paquete, no que lo entregó)" : ""}: confírmalo con el repartidor antes de darlo por cerrado.
                  </p>
                )}
                {entrega.destino && <span className="text-xs text-muted-foreground">Destino: {entrega.destino}</span>}
                {entrega.causa && <span className="text-xs text-muted-foreground">Último motivo: {entrega.causa}</span>}
                {!!entrega.visitas && <span className="text-xs text-warning">{entrega.visitas} {entrega.visitas === 1 ? "visita" : "visitas"} sin entregar</span>}
                {entrega.rastreo && entrega.rastreo.length > 0 && (
                  <details className="text-sm">
                    <summary className="cursor-pointer text-xs font-medium text-primario">Ver el rastreo ({entrega.rastreo.length} movimientos)</summary>
                    <ol className="m-0 mt-2 flex list-none flex-col gap-1 p-0">
                      {[...entrega.rastreo].reverse().map((r, i) => (
                        <li key={i} className="flex gap-3 text-xs">
                          <span className="w-28 shrink-0 text-muted-foreground tabular-nums">
                            {r.fecha ? formatearFecha(r.fecha) : ""} {r.hora?.slice(0, 5) ?? ""}
                          </span>
                          <span>{r.estado}</span>
                        </li>
                      ))}
                    </ol>
                  </details>
                )}
              </div>
            ) : (
              <p className="m-0 text-sm text-muted-foreground">Ni Monday ni Servientrega tienen registrado este pedido todavía.</p>
            )}
            {/* Verificado o rechazado sin salir de la ficha (11 dic 2026): es «Estado asesores» y «Observaciones asesores» de Devoluciones. */}
            {orden.devoluciones?.map((d) => (
              <VerificarDevolucion key={`${d.itemId}|${d.nota ?? ""}`} fila={d} puede={!!orden.puedeVerificar} />
            ))}
            <dl className="m-0 flex flex-col gap-1.5">
              <Dato etiqueta="Transportista">{orden.envioDrop?.transportadora ?? o.transportista ?? "—"}</Dato>
              {(orden.envioDrop?.guia ?? o.guia) && <Dato etiqueta="Guía">{orden.envioDrop?.guia ?? o.guia}</Dato>}
              {(o.despachada_en || o.fecha_envio) && <Dato etiqueta="Despachado">{formatearFecha((o.despachada_en ?? o.fecha_envio)!.slice(0, 10))}</Dato>}
              {o.entregada_en && <Dato etiqueta="Entregado">{formatearFecha(o.entregada_en.slice(0, 10))}</Dato>}
              {o.fecha_devolucion && <Dato etiqueta="Devuelto">{formatearFecha(o.fecha_devolucion)}</Dato>}
              {o.motivo_cancelacion && <Dato etiqueta="Motivo">{o.motivo_cancelacion}</Dato>}
            </dl>
          </Seccion>

          {!sinPostventaDeMonday && (
          <Seccion id={sid("postventa")} titulo={S("postventa").titulo} icono={S("postventa").icono} extra={<span className="text-xs text-muted-foreground">una línea por solicitud</span>}>
            {/* El botón único (28 dic 2026, pedido de María José): abre la plantilla con el pedido puesto. Pedidos entregados, o pagados por adelantado sin entregar. */}
            {puedeEscribir && o.estado_entrega !== "cancelada" && (o.estado_entrega === "entregada" || o.fase === "entregada" || /^paid$/i.test(o.estado_pago ?? "") || !!orden.pagoAdelantado?.en) && (
              <Link href={`/despacho-ciudad/cambios/nueva?orden=${orden.id}`} className="boton-neon mb-2 inline-flex min-h-9 items-center self-start rounded-md px-3.5 text-[13px] font-medium text-white">
                Cambios, reembolsos y complementos
              </Link>
            )}
            {orden.postventa.length ? (
              orden.postventa.map((c, i) => <CasoPostventa key={i} c={c} codigoPais={codigoPais} />)
            ) : (
              <p className="m-0 text-sm text-muted-foreground">Este pedido no tiene cambios, reembolsos ni complementos.</p>
            )}
          </Seccion>
          )}

          <Seccion id={sid("notas")} titulo={S("notas").titulo} icono={S("notas").icono} extra={<span className="text-xs text-muted-foreground">quedan en el sistema, no en Shopify</span>}>
            <NotasOrden key={`${orden.id}-${orden.notas.length}`} ordenId={orden.id} notas={orden.notas} puedeEscribir={puedeEscribir} />
          </Seccion>

          {deShopify && (
            <Seccion id={sid("comprobantes")} titulo={S("comprobantes").titulo} icono={S("comprobantes").icono} extra={<span className="text-xs text-muted-foreground">quedan en el pedido de Shopify</span>}>
              <ComprobantesPedido key={orden.id} ordenId={orden.id} />
              {orden.conciliado && (
                <p className="m-0 text-sm">
                  <span className="text-muted-foreground">Conciliado con </span>
                  {[orden.conciliado.banco, `${orden.conciliado.fecha.slice(8, 10)}/${orden.conciliado.fecha.slice(5, 7)}`, orden.conciliado.a].filter(Boolean).join(" · ")}
                  <Link href={enlaceDeConciliado(orden.conciliado)} className="ml-2 font-medium text-primario underline-offset-2 hover:underline">
                    Ver la entrada
                  </Link>
                </p>
              )}
              <PagoAnticipado
                key={`pa-${orden.id}`}
                ordenId={orden.id}
                marcado={orden.pagoAdelantado ?? null}
                enEspera={enEsperaDePago}
                puede={codigoPais === PAIS_ADELANTADO && conGestionAtc && puedeEscribir && !esc.soloFinanzas && o.estado_entrega !== "cancelada" && !cerradoPorFinanzas(etiquetas, o.estado_pago ?? null) && !(orden.pagoAdelantado && /^paid$/i.test(o.estado_pago ?? ""))}
                alHecho={alHecho}
              />
            </Seccion>
          )}

          <Seccion id={sid("historial")} titulo={S("historial").titulo} icono={S("historial").icono} extra={<span className="text-xs text-muted-foreground">del más nuevo al más viejo</span>}>
            <ol className="m-0 flex list-none flex-col gap-2.5 p-0 text-sm">
              {orden.eventos.map((e, i) => (
                <li key={i} className="flex gap-2.5">
                  <span aria-hidden="true" className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${e.fase_despues === "devuelta" || e.fase_despues === "cancelada" || e.fase_despues === "fallida" ? "bg-destructive" : "bg-primario"}`} />
                  <span className="flex min-w-0 flex-col">
                    <span>
                      {e.tipo === "fase" && e.fase_despues ? (
                        <>
                          <b>{ETIQUETA_FASE[e.fase_despues] ?? e.fase_despues}</b>
                          {e.fase_antes ? <span className="text-muted-foreground"> (antes {ETIQUETA_FASE[e.fase_antes]?.toLowerCase() ?? e.fase_antes})</span> : null}
                        </>
                      ) : e.tipo === "etiqueta" ? (
                        <b>Etiquetas en Shopify</b>
                      ) : (
                        <b>{e.tipo}</b>
                      )}
                      {e.detalle ? <span className="text-muted-foreground"> · {e.tipo === "etiqueta" ? e.detalle.replace(/^Etiquetas en Shopify: /, "") : e.detalle}</span> : null}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {e.usuario ?? "Sistema"} · {momento(e.creado_en)}
                    </span>
                  </span>
                </li>
              ))}
              {o.creado_en && (
                <li className="flex gap-2.5">
                  <span aria-hidden="true" className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-border-control" />
                  <span className="flex flex-col">
                    <b>Llegó al sistema</b>
                    <span className="text-xs text-muted-foreground">
                      {deShopify ? "de Shopify" : "con el Excel de Finanzas"} · {momento(o.creado_en)}
                    </span>
                  </span>
                </li>
              )}
              <li className="flex gap-2.5">
                <span aria-hidden="true" className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-border-control" />
                <span className="flex flex-col">
                  <b>{o.creado_origen ? "Creado en Shopify" : "Fecha del pedido"}</b>
                  <span className="text-xs text-muted-foreground">{o.creado_origen ? momento(o.creado_origen) : `${formatearFecha(o.fecha)} (el Excel no trae la hora)`}</span>
                </span>
              </li>
            </ol>
          </Seccion>

          {/* Los botones de acción, como en la app de Jorge. Con la gestión (manual ATC), cada uno escribe en Shopify y deja su línea en la cronología;
              apagados mientras Shopify sea de solo lectura (nada cambia de estado sin registro). */}
          <div className="sticky bottom-0 z-[5] mt-auto flex flex-wrap items-end gap-2 border-t border-border bg-card px-4 py-3">
            {conGestionAtc && (
              <div className="min-w-0 flex-1 basis-72">
                <GestionPedido
                  ordenId={orden.id}
                  etiquetas={etiquetas}
                  codigoPais={codigoPais}
                  estadoEntrega={o.estado_entrega ?? null}
                  estadoPago={o.estado_pago ?? null}
                  entregadoShopify={!!orden.entregadoShopify}
                  entregaManual={entregaManual(orden.eventos)}
                  entregaContradicha={(o.estado_entrega === "entregada" || o.fase === "entregada") && !!sit && sit.situacion !== "entregado"}
                  esperaLevantada={esperaLevantadaEnNotas(orden.notas) || esperaLevantada(orden.eventos)}
                  pagoPrevio={orden.pagoPrevio ?? null}
                  pagoAdelantado={!!orden.pagoAdelantado}
                  enEsperaDePago={enEsperaDePago}
                  guia={o.guia ?? null}
                  guiaSinCargar={orden.guiaSinCargar ?? null}
                  programado={orden.programado ?? null}
                  finanzas={!!esc.finanzas}
                  soloFinanzas={!!esc.soloFinanzas || !puedeEscribir}
                  alHecho={alHecho}
                />
              </div>
            )}
            {/* «Confirmar pedido» (19 nov 2026): pone la etiqueta «CONFIRMADO» en Shopify, que es lo que el sistema lee como confirmado. */}
            {esc.activa &&
              !conGestionAtc &&
              (confirmada ? (
                <span className="inline-flex items-center gap-1.5 rounded-md bg-success-soft px-3 py-1.5 text-[13px] font-semibold text-success">
                  <CheckIcon className="h-3.5 w-3.5" aria-hidden="true" />
                  Confirmado
                </span>
              ) : (
                <button
                  type="button"
                  disabled={cambiando}
                  onClick={() => cambiarEtiquetas([ETIQUETA_CONFIRMADA], [], "Pedido confirmado: la etiqueta «CONFIRMADO» quedó en Shopify.")}
                  className={`inline-flex items-center gap-1.5 rounded-md bg-primario px-3 py-1.5 text-[13px] font-semibold text-white disabled:opacity-50 ${anilloFoco}`}
                >
                  <CheckIcon className="h-3.5 w-3.5" aria-hidden="true" />
                  {cambiando ? "Guardando…" : "Confirmar pedido"}
                </button>
              ))}
            {!conGestionAtc && ACCIONES.filter((a) => !esc.activa || a !== "Confirmar pedido").map((a) => (
              <Tooltip key={a} texto="Todavía no: por ahora desde el sistema solo se cambian las etiquetas del pedido en Shopify (y «Confirmar pedido», si la tienda lo tiene encendido).">
                <button type="button" aria-disabled="true" className="cursor-not-allowed rounded-md border border-border bg-muted/50 px-3 py-1.5 text-[13px] font-medium text-muted-foreground">
                  {a}
                </button>
              </Tooltip>
            ))}
            {orden.enShopify && (
              <a href={orden.enShopify} target="_blank" rel="noreferrer" className={`ml-auto rounded-md border border-border bg-card px-3 py-1.5 text-[13px] font-medium hover:bg-muted ${anilloFoco}`}>
                Ver en Shopify ↗
              </a>
            )}
          </div>
        </div>
        {/* El chat del cliente (13 nov 2026, pedido de Hernán): a la derecha de la ficha, tenga o no chat; un solo chat montado (cada uno se lee cada 8 s).
            Solo en una ficha muy angosta (celular) baja al final. */}
        <aside id={`chat-${orden.id}`} aria-label="WhatsApp del cliente" className="flex h-[28rem] min-h-0 flex-col border-t border-border @2xl:h-auto @2xl:border-t-0 @2xl:border-l">
          {codigoPais === "VE" ? (
            <ChatLilibot nombre={orden.cliente?.nombre ?? null} telefono={orden.cliente?.telefono ?? null} />
          ) : (
          <ChatsDeLaOrden key={orden.id} ordenId={orden.id} nombre={orden.cliente?.nombre ?? null} telefono={orden.cliente?.telefono ?? null} puedeEscribir={puedeEscribir} respaldo={<ChatCliente orden={orden} />} chatInicial={chatInicial} chats={chatsDelPedido} recargarChats={recargarChats} abrir={abrirChat} />
          )}
        </aside>
      </div>
    </div>
  );
}
