"use client";

import { diaEnPanama, formatoFecha } from "@/lib/dia-panama";
import { useRouter } from "next/navigation";
import { useCallback, useMemo, useState } from "react";
import type { IconoComp } from "@/components/tabla/botones-vista";
import { TablaDatos, type ColumnaTabla } from "@/components/tabla/tabla-datos";
import { Indicador, Pastilla, TableroIndicadores } from "@/components/panel/piezas-panel";
import { formatearMoneda } from "@/lib/formato";
import { anilloFoco } from "@/components/ui/field";
import { Tooltip } from "@/components/ui/tooltip";
import { TarjetaEmergente } from "@/components/ui/tarjeta-emergente";
import { AlertaIcon, CalendarioIcon, CerrarIcon, ChatIcon, CheckIcon, ShopifyLogo, WhatsAppLogo, DeshacerIcon, EnvioIcon, EtiquetaIcon, InventarioIcon, MargenIcon, PedidoIcon, ProductoIcon, TiendaIcon } from "@/lib/nav-icons";
import { SIN_VALOR, type DefTabla } from "@/lib/tabla/motor";
import type { NombreFilas } from "@/lib/tabla/pie";
import { ESTADOS_PEDIDO, diaPanama, resumirPedidos, type EstadoPedido } from "@/lib/tienda/resumen";
import type { PedidoFila } from "@/lib/tienda/datos";
import { VISTAS_ATC, ahoraMs } from "@/lib/tienda/gestion-atc";
import { etiquetaEntrega } from "@/lib/tienda/entregas-monday";

/** Cómo pagó al recibir (14 nov 2026). */
const PAGO_ENTREGA: Record<string, string> = { efectivo: "Efectivo", yappy: "Yappy", transferencia: "Transferencia", tarjeta: "Tarjeta", otro: "Otro" };
import { FichaPedido } from "./ficha-pedido";
import { pendientesPorPedido } from "@/lib/tienda/chat-tienda";
import { BotonSinResponder, CasillaLeidos, ChatSinPedido, LogoWhatsapp, MarcaSalidaPendiente, MarcarWhatsappLista, useFilasSinResponder, usePendientesWhatsapp } from "./whatsapp-pendientes";
import type { ProgramadosDeTiendas } from "@/lib/tienda/programados-datos";
import { ProgramadosLista } from "./programados-lista";
import type { FilaServientrega } from "@/lib/tienda/en-servientrega";
import { EnServientregaLista } from "./en-servientrega-lista";
import { PAIS_DE_DROP } from "@/lib/plataformas";
import { PAIS_DE_LILIBOT } from "@/lib/tienda/lilibot";
import { CeldaEtiquetas, EditorEtiquetasLista } from "./etiquetas-lista";

const ESTADO = new Map(ESTADOS_PEDIDO.map((e) => [e.id, e]));
export const NOMBRE: NombreFilas = { singular: "pedido", plural: "pedidos" };
export const ICONOS: Record<string, IconoComp> = {
  estado: PedidoIcon,
  entrada: ChatIcon,
  tienda: TiendaIcon,
  zona: EnvioIcon,
  corregimiento: EnvioIcon,
  producto: ProductoIcon,
  etiqueta: EtiquetaIcon,
  riesgo: AlertaIcon,
  transportista: EnvioIcon,
  fecha: CalendarioIcon,
  confirmacion: CheckIcon,
  total: MargenIcon,
};
/** Por dónde entró el pedido, como en Mi Reto Digital: el ícono va antes del número. */
const ENTRADA = {
  bot: { texto: "Nació en WhatsApp (bot o asesora)", icono: WhatsAppLogo, clase: "" },
  shopify: { texto: "Entró por la página", icono: ShopifyLogo, clase: "" },
} as const;

/** Lo que no tiene una conversación sin pedido. */
const vacio = <span className="text-muted-foreground">—</span>;

function NumeroPedido({ p }: { p: PedidoFila }) {
  if (p.sinPedido) return <span className="whitespace-nowrap pl-5 font-medium text-muted-foreground">Sin pedido</span>;
  const e = p.entrada ? ENTRADA[p.entrada] : null;
  return (
    <span className="flex items-center gap-1.5 whitespace-nowrap">
      {e ? (
        <Tooltip texto={e.texto}>
          <span tabIndex={0} aria-label={e.texto} className="inline-flex">
            <e.icono className={`h-4 w-4 ${e.clase}`.trim()} />
          </span>
        </Tooltip>
      ) : (
        <span aria-hidden="true" className="inline-block w-4" />
      )}
      {p.numero}
    </span>
  );
}

// «Bajo» en gris (12 nov 2026, como en Mi Reto Digital): sin nada en contra o su primer pedido.
const RIESGO: Record<string, { etiqueta: string; tono?: "aviso" | "peligro" }> = { bajo: { etiqueta: "Bajo" }, medio: { etiqueta: "Medio", tono: "aviso" }, alto: { etiqueta: "Alto", tono: "peligro" } };

function cuando(iso: string, sinHora = false): string {
  const d = new Date(iso);
  // Del Excel de Finanzas: solo el día (no tiene hora).
  if (sinHora) return formatoFecha(d, "es-PA", { day: "numeric", month: "short", timeZone: "America/Panama" });
  const dia = (x: Date) => diaEnPanama(x);
  const hoy = new Date();
  const hora = formatoFecha(d, "es-PA", { hour: "2-digit", minute: "2-digit", timeZone: "America/Panama" });
  if (dia(d) === dia(hoy)) return `hoy ${hora}`;
  if (dia(d) === dia(new Date(hoy.getTime() - 86_400_000))) return `ayer ${hora}`;
  return `${formatoFecha(d, "es-PA", { day: "numeric", month: "short", timeZone: "America/Panama" })} ${hora}`;
}

export interface Contexto {
  codigoPais: string;
  tiendas: Record<string, string>;
  /** Mensajes de WhatsApp sin responder por pedido (iComfly): el numerito rojo sobre el logo del cliente. */
  whatsapp?: Record<string, number>;
}

/** Las columnas, como en Mi Reto Digital: se ocultan y se reordenan desde «Columnas». */
export const COLUMNAS: ColumnaTabla<PedidoFila, Contexto>[] = [
  { id: "pedido", label: "Pedido", ocultable: false, clase: "font-semibold text-primario whitespace-nowrap", render: (p) => <NumeroPedido p={p} /> },
  { id: "tienda", label: "Tienda", ocultable: true, clase: "whitespace-nowrap", render: (p, c) => c.tiendas[p.tiendaId] ?? "—" },
  { id: "fecha", label: "Fecha", ocultable: true, clase: "text-muted-foreground whitespace-nowrap", render: (p) => cuando(p.creado, p.sinHora) },
  {
    id: "cliente",
    label: "Cliente",
    ocultable: true,
    // El logo de WhatsApp si el cliente tiene teléfono (13 nov 2026, pedido de Hernán): su chat se ve a la derecha de la ficha del pedido. Con mensajes
    // sin responder, cuántos son en rojo encima (3 dic 2026).
    render: (p, c) => {
      const n = c.whatsapp?.[p.id] ?? 0;
      return (
        <span className="flex max-w-[8.5rem] items-center gap-1.5" title={p.cliente ?? undefined}>
          {p.pedidosCliente != null || n > 0 || !!p.chat ? <LogoWhatsapp pedido={p} n={n} /> : <MarcaSalidaPendiente pedido={p} />}
          <span className={`truncate ${n > 0 ? "ml-1 font-semibold" : ""}`}>{p.cliente ?? "—"}</span>
          {p.porCita && (
            <span className="shrink-0 text-[11px] text-primario" title="Este chat es de otro número: el cliente nombró este pedido en la conversación">
              por el chat
            </span>
          )}
          {p.leidoPor && (
            <span className="shrink-0 text-[11px] text-muted-foreground" title={`Marcado como leído por ${p.leidoPor}`}>
              leído
            </span>
          )}
        </span>
      );
    },
  },
  {
    id: "pedidos",
    label: "Pedidos",
    descripcion: "Cuántos pedidos tiene el cliente en total (por su teléfono), contando este.",
    ocultable: true,
    // Centradas y del ancho de su contenido (13 nov 2026, pedido de Hernán: había mucho espacio entre el cliente y los números).
    alinear: "centro",
    clase: "tabular-nums",
    render: (p) => p.pedidosCliente ?? "—",
  },
  {
    id: "riesgo",
    label: "Riesgo",
    descripcion: "Por el historial del cliente: medio si tuvo una devolución o cancelación y pocas entregas; alto si tuvo dos o más y más que entregas.",
    ocultable: true,
    alinear: "centro",
    render: (p) => (p.riesgo ? <Pastilla tono={RIESGO[p.riesgo].tono}>{RIESGO[p.riesgo].etiqueta}</Pastilla> : <span className="text-muted-foreground">—</span>),
  },
  {
    id: "productos",
    label: "Productos",
    ocultable: true,
    // Con la foto del producto (la de Shopify), como en Mi Reto Digital. Al pasar el cursor por la foto se ve grande, como en
    // Inventario o Compras (23 nov 2026, pedido de Hernán).
    render: (p) => (
      <span className="flex max-w-[9rem] items-center gap-1.5">
        {p.foto && (
          <TarjetaEmergente
            clase="rounded-lg border border-border bg-card p-1.5 shadow-lg"
            claseEnvoltura="shrink-0"
            contenido={
              // eslint-disable-next-line @next/next/no-img-element
              <img src={p.foto} alt={p.productos ?? ""} className="max-h-72 max-w-72 rounded-md object-contain" />
            }
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={p.foto} alt="" loading="lazy" className="h-6 w-6 rounded border border-border object-cover" />
          </TarjetaEmergente>
        )}
        <span className="truncate" title={p.productos ?? undefined}>
          {p.productos ?? "—"}
        </span>
      </span>
    ),
  },
  { id: "total", label: "Total", ocultable: true, clase: "text-right tabular-nums whitespace-nowrap", render: (p, c) => (p.sinPedido ? vacio : formatearMoneda(p.total, c.codigoPais)) },
  {
    id: "estado",
    label: "Estado",
    ocultable: true,
    render: (p) => {
      if (p.sinPedido) return vacio;
      const e = ESTADO.get(p.estado)!;
      // En camino: lo último que dice Monday (o SISCORE) del pedido, con el motivo al pasar el cursor.
      const monday = p.estado === "en_camino" ? etiquetaEntrega(p.entrega) : null;
      return (
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
          <Pastilla tono={e.tono}>{e.etiqueta}</Pastilla>
          {p.esperaPago && p.estado !== "cancelado" && p.estado !== "entregado" && (
            <span className="text-xs font-semibold text-primario" title="Pagado por adelantado: no sale a despacho hasta que Conciliación vea el dinero en el banco">
              Espera su pago
            </span>
          )}
          {/* La novedad de Servientrega sin gestionar va en rojo (1 dic 2026, pedido de Beatriz): la asesora tiene que hablar con el cliente. */}
          {p.novedadServientrega && !["cancelado", "entregado", "devuelto"].includes(p.estado) ? (
            <span className="max-w-[12rem] truncate text-xs font-semibold text-destructive" title={`Novedad de Servientrega: ${p.novedadServientrega}`}>
              Servientrega: {p.novedadServientrega}
            </span>
          ) : (
            monday && (
              <span className="max-w-[9rem] truncate text-xs font-medium text-primary" title={[monday, p.entrega?.repartidor, p.entrega?.causa].filter(Boolean).join(" · ")}>
                {monday}
              </span>
            )
          )}
          {/* El caso de cambios y reembolsos de Monday (14 nov 2026), en cualquier estado del pedido. */}
          {p.postventa && (
            <span className="max-w-[10rem] truncate text-xs font-medium text-primary" title={`Cambios y reembolsos (Monday): ${p.postventa}`}>
              {p.postventa}
            </span>
          )}
        </span>
      );
    },
  },
  {
    id: "direccion",
    label: "Dirección",
    ocultable: true,
    // Una sola línea, como una lista: la zona y el lugar, y la dirección en gris; entera al pasar el cursor.
    render: (p) => {
      const lugar = [p.provincia, p.ciudad].filter(Boolean).join(", ");
      const todo = [lugar, p.direccion].filter(Boolean).join(" · ");
      return (
        <span className="block max-w-[10rem] truncate" title={todo || undefined}>
          {lugar || "—"}
          {p.direccion && <span className="text-muted-foreground"> · {p.direccion}</span>}
        </span>
      );
    },
  },
  {
    id: "etiquetas",
    label: "Etiquetas",
    ocultable: true,
    render: (p) => <CeldaEtiquetas pedido={p} />,
  },
  {
    id: "transportista",
    label: "Transportista",
    ocultable: true,
    oculta: true,
    clase: "text-muted-foreground whitespace-nowrap",
    render: (p) => (p.transportista ? `${p.transportista}${p.guia ? ` · ${p.guia}` : ""}` : "—"),
  },
];

/** Los filtros y la descarga de la lista (la tienda solo si hay varias). */
export function defPedidos(tiendas: Record<string, string>): DefTabla<PedidoFila> {
  return {
    clave: "tienda-pedidos",
    campos: [
      // La búsqueda de la barra: número, cliente, guía, dirección y productos.
      { id: "buscar", etiqueta: "Buscar", tipo: "texto", sinCsv: true, valor: (p) => [p.numero, p.cliente, p.guia, p.direccion, p.ciudad, p.provincia, p.productos].filter(Boolean).join(" ") },
      {
        id: "estado",
        etiqueta: "Estado",
        tipo: "seleccion",
        valores: (p) => (p.sinPedido ? [] : [p.estado]),
        opciones: () => ESTADOS_PEDIDO.map((e) => ({ valor: e.id, etiqueta: e.etiqueta })),
        agrupable: true,
      },
      ...(Object.keys(tiendas).length > 1
        ? [{ id: "tienda", etiqueta: "Tienda", tipo: "seleccion" as const, valores: (p: PedidoFila) => [p.tiendaId], formatearValor: (v: string) => tiendas[v] ?? v, agrupable: true }]
        : []),
      {
        id: "entrada",
        etiqueta: "Entró por",
        tipo: "seleccion",
        valores: (p) => [p.entrada ?? "excel"],
        opciones: () => [
          { valor: "shopify", etiqueta: "Shopify" },
          { valor: "bot", etiqueta: "El bot por WhatsApp" },
          { valor: "excel", etiqueta: "Excel de Finanzas" },
        ],
        agrupable: true,
      },
      { id: "zona", etiqueta: "Zona", tipo: "seleccion", valores: (p) => [p.provincia ?? SIN_VALOR], etiquetaSinValor: "Sin zona", agrupable: true },
      { id: "corregimiento", etiqueta: "Lugar", tipo: "seleccion", valores: (p) => [p.ciudad ?? SIN_VALOR], etiquetaSinValor: "Sin lugar", agrupable: true },
      { id: "producto", etiqueta: "Producto", tipo: "seleccion", valores: (p) => (p.productosLista?.length ? p.productosLista : [SIN_VALOR]), etiquetaSinValor: "Sin producto" },
      { id: "etiqueta", etiqueta: "Etiqueta", tipo: "seleccion", valores: (p) => (p.etiquetas?.length ? p.etiquetas : [SIN_VALOR]), etiquetaSinValor: "Sin etiquetas" },
      {
        id: "riesgo",
        etiqueta: "Riesgo",
        tipo: "seleccion",
        valores: (p) => [p.riesgo ?? "ninguno"],
        opciones: () => [
          { valor: "alto", etiqueta: "Alto" },
          { valor: "medio", etiqueta: "Medio" },
          { valor: "bajo", etiqueta: "Bajo" },
          { valor: "ninguno", etiqueta: "Sin dato (sin teléfono)" },
        ],
      },
      { id: "transportista", etiqueta: "Transportista", tipo: "seleccion", valores: (p) => [p.transportista ?? SIN_VALOR], etiquetaSinValor: "Sin transportista", agrupable: true },
      // Lo que dice Monday (o SISCORE) de los que van en camino (13 nov 2026): para filtrar y contar los POSPUESTO, FALLIDO, RECOLECTADO, DESINTEGRADO.
      {
        id: "monday",
        etiqueta: "Monday",
        tipo: "seleccion",
        valores: (p) => (p.estado === "en_camino" ? [etiquetaEntrega(p.entrega) ?? SIN_VALOR] : []),
        etiquetaSinValor: "En camino sin registro",
        agrupable: true,
      },
      // Cómo pagó al recibir, según el repartidor en Monday (14 nov 2026): la «FORMA DE PAGO» del Excel Matriz.
      {
        id: "pago",
        etiqueta: "Pagó con",
        tipo: "seleccion",
        valores: (p) => (p.estado === "entregado" ? [PAGO_ENTREGA[p.pagoEntrega ?? ""] ?? SIN_VALOR] : []),
        etiquetaSinValor: "Entregado sin forma de pago",
        agrupable: true,
      },
      // Monday «CAMBIOS Y REEMBOLSOS» (14 nov 2026): el caso más reciente del pedido («Reembolso · Hecho», «Cambio · En Proceso»).
      {
        id: "postventa",
        etiqueta: "Cambios y reembolsos",
        tipo: "seleccion",
        valores: (p) => [p.postventa ?? SIN_VALOR],
        etiquetaSinValor: "Sin cambios ni reembolsos",
        agrupable: true,
      },
      { id: "fecha", etiqueta: "Fecha", tipo: "fecha", valor: (p) => diaPanama(p.creado) },
      { id: "total", etiqueta: "Total", tipo: "numero", valor: (p) => p.total },
    ],
    total: (p) => p.total,
    csvAntes: [
      { etiqueta: "Pedido", valor: (p) => p.numero },
      { etiqueta: "Entró por", valor: (p) => (p.entrada ? ENTRADA[p.entrada].texto : "Excel de Finanzas") },
      { etiqueta: "Tienda", valor: (p) => tiendas[p.tiendaId] ?? "" },
      { etiqueta: "Fecha y hora", valor: (p) => cuando(p.creado, p.sinHora) },
      { etiqueta: "Cliente", valor: (p) => p.cliente },
      { etiqueta: "Pedidos del cliente", valor: (p) => p.pedidosCliente ?? null },
      { etiqueta: "Productos", valor: (p) => (p.productosLista ?? []).join(" | ") },
      { etiqueta: "Unidades", valor: (p) => p.unidades },
      { etiqueta: "Dirección", valor: (p) => p.direccion ?? "" },
      { etiqueta: "Guía", valor: (p) => p.guia ?? "" },
      { etiqueta: "Monday / SISCORE", valor: (p) => (p.estado === "en_camino" ? (etiquetaEntrega(p.entrega) ?? "") : "") },
      { etiqueta: "Motivo (Monday)", valor: (p) => (p.estado === "en_camino" ? (p.entrega?.causa ?? "") : "") },
      { etiqueta: "Cambios y reembolsos", valor: (p) => p.postventa ?? "" },
      { etiqueta: "Despachado", valor: (p) => (p.despachadoEn ? diaPanama(p.despachadoEn) : "") },
      { etiqueta: "Pagó con", valor: (p) => PAGO_ENTREGA[p.pagoEntrega ?? ""] ?? "" },
    ],
    pdf: ["Pedido", "Fecha y hora", "Cliente", "Productos", "Total", "Estado", "Zona", "Lugar"],
  };
}

/**
 * Gestión de tienda › Pedidos (12 nov 2026, como en Mi Reto Digital): el tablero de tarjetas (filtran la lista al pulsarlas) y la lista con la barra común
 * —buscar, filtros por estado, zona, lugar, producto, etiqueta, riesgo y transportista, columnas que se ocultan y se reordenan, y Descargar—. Tocar
 * cualquier parte de una fila abre la ficha del pedido a un lado, sin salir de la lista.
 */
export function PedidosTienda({
  pedidos,
  codigoPais,
  tiendas,
  tiendasChat,
  sinVincular,
  conectada,
  abrirInicial = null,
  programados,
  enServientrega,
  hoy,
  vistaInicial = null,
}: {
  pedidos: PedidoFila[];
  codigoPais: string;
  tiendas: Record<string, string>;
  /** Las tiendas que se están mirando: de ellas son los chats sin responder. */
  tiendasChat: string[];
  /** Variantes de Shopify de esas tiendas que todavía no tienen producto nuestro. */
  sinVincular: number;
  /** Si alguna de las tiendas que se miran ya está conectada (sin eso, la lista vacía lo explica). */
  conectada: boolean;
  /** El pedido que llega en la dirección (`?pedido=`): se abre su ficha al entrar (el enlace copiado o el aviso de «Nuevo pedido»). */
  abrirInicial?: string | null;
  /** La vista «Programados» (30 nov 2026): no depende del periodo. */
  programados: ProgramadosDeTiendas;
  /** Con guía de Servientrega y sin entregar, del que lleva más tiempo al que menos: no depende del periodo. */
  enServientrega: FilaServientrega[];
  /** Hoy en Panamá (AAAA-MM-DD), para «cuánto falta». */
  hoy: string;
  /** La vista que llega en la dirección (`?vista=`): el aviso de novedades de Servientrega abre «Novedad Servientrega» (1 dic 2026). */
  vistaInicial?: string | null;
}) {
  const router = useRouter();
  const [estado, setEstado] = useState<EstadoPedido | null>(null);
  // Las vistas del manual ATC (24 nov 2026): reemplazan las pestañas del Sheet de atención al cliente. Una vista y una tarjeta no se combinan.
  const [vista, setVista] = useState<string | null>(vistaInicial);
  const [ahora] = useState(ahoraMs);
  const [abierto, setAbierto] = useState<string | null>(abrirInicial);
  const [orden, setOrden] = useState<string[]>([]);
  // Si ya se está en Pedidos y llega otro `?pedido=` (el «Ver» del aviso de «Nuevo pedido»), se abre esa ficha (se ajusta al dibujar, sin efecto).
  const [inicialVisto, setInicialVisto] = useState(abrirInicial);
  if (abrirInicial !== inicialVisto) {
    setInicialVisto(abrirInicial);
    if (abrirInicial) setAbierto(abrirInicial);
  }
  const r = useMemo(() => resumirPedidos(pedidos), [pedidos]);
  const conteoVistas = useMemo(() => VISTAS_ATC.map((v) => ({ ...v, n: pedidos.filter((p) => v.incluye(p, ahora)).length })), [pedidos, ahora]);
  const enProgramados = vista === "programados";
  const viendoServientrega = vista === "servientrega";
  const filasBase = useMemo(() => {
    const v = VISTAS_ATC.find((x) => x.id === vista);
    if (v) return pedidos.filter((p) => v.incluye(p, ahora));
    return estado ? pedidos.filter((p) => p.estado === estado) : pedidos;
  }, [pedidos, estado, vista, ahora]);
  const def = useMemo(() => defPedidos(tiendas), [tiendas]);
  // Las conversaciones sin responder de las tiendas de la página: el numerito de cada pedido y el filtro «WhatsApp sin responder».
  const pendientes = usePendientesWhatsapp(tiendasChat, abierto);
  const whatsapp = useMemo(
    () => pendientesPorPedido(pedidos, pendientes.chats),
    [pedidos, pendientes.chats],
  );
  const whatsappServientrega = useMemo(() => pendientesPorPedido(enServientrega, pendientes.chats), [enServientrega, pendientes.chats]);
  // «WhatsApp sin responder» (3 dic 2026): la misma tabla, una fila por conversación pendiente con su pedido más reciente (aunque sea de otro periodo).
  const [soloChat, setSoloChat] = useState(false);
  const [conLeidos, setConLeidos] = useState(false);
  const conversaciones = useFilasSinResponder(tiendasChat, soloChat, `${pendientes.chats.map((x) => `${x.conversacion}:${x.cuenta}`).join(",")}|${pendientes.leidos.length}|${abierto ?? ""}`, conLeidos);
  const [chatSuelto, setChatSuelto] = useState<PedidoFila | null>(null);
  // La conversación de la fila con que se abrió el pedido (puede ser de otro número).
  const [chatInicial, setChatInicial] = useState<number | null>(null);
  const filas = useMemo(() => {
    if (!soloChat) return filasBase;
    const todas = conversaciones?.filas ?? [];
    // Las tarjetas y las vistas de arriba siguen valiendo; las conversaciones sin pedido solo salen sin ellas.
    const v = VISTAS_ATC.find((x) => x.id === vista);
    if (v) return todas.filter((p) => !p.sinPedido && v.incluye(p, ahora));
    return estado ? todas.filter((p) => !p.sinPedido && p.estado === estado) : todas;
  }, [soloChat, filasBase, conversaciones, vista, estado, ahora]);
  const contexto = useMemo(
    () => ({ codigoPais, tiendas, whatsapp: soloChat ? (conversaciones?.mensajes ?? {}) : whatsapp }),
    [codigoPais, tiendas, whatsapp, soloChat, conversaciones],
  );
  const columnas = useMemo(() => (Object.keys(tiendas).length > 1 ? COLUMNAS : COLUMNAS.filter((c) => c.id !== "tienda")), [tiendas]);
  const pct = (n: number | null) => (n === null ? "—" : `${n.toLocaleString("es-PA")} %`);
  const num = (n: number) => n.toLocaleString("es-PA");
  const alternar = (e: EstadoPedido) => {
    setVista(null);
    setEstado((x) => (x === e ? null : e));
  };
  const alternarVista = (id: string) => {
    setEstado(null);
    setVista((x) => (x === id ? null : id));
  };

  // La ficha abierta queda en la dirección (`?pedido=`), así se puede copiar o recargar.
  const marcarEnDireccion = useCallback((id: string | null) => {
    const u = new URL(window.location.href);
    if (id) u.searchParams.set("pedido", id);
    else u.searchParams.delete("pedido");
    window.history.replaceState(window.history.state, "", u.toString());
  }, []);
  const abrir = useCallback(
    (id: string) => {
      setAbierto(id);
      marcarEnDireccion(id);
    },
    [marcarEnDireccion],
  );

  return (
    <div className="flex flex-col gap-5">
      {/* El tablero de tarjetas de Compras (17 nov 2026, pedido de Hernán: igual que las demás pantallas); cada tarjeta filtra la lista. */}
      <TableroIndicadores etiqueta="Tablero de pedidos">
        <Indicador titulo="Pedidos" icono={PedidoIcon} color="violeta" valor={num(r.pedidos)} detalle="todos los del periodo" alPulsar={() => { setEstado(null); setVista(null); }} activo={!estado && !vista} />
        <Indicador titulo="Por confirmar" icono={AlertaIcon} color="ambar" punto={r.porEstado.nuevo ? "aviso" : undefined} valor={num(r.porEstado.nuevo)} detalle="esperan llamada o mensaje" alPulsar={() => alternar("nuevo")} activo={estado === "nuevo"} />
        <Indicador titulo="Confirmados" icono={CheckIcon} color="azul" valor={num(r.porEstado.confirmado)} detalle={`${pct(r.confirmacion)} pasó la confirmación`} alPulsar={() => alternar("confirmado")} activo={estado === "confirmado"} />
        <Indicador titulo="En camino" icono={EnvioIcon} color="violeta" punto={r.porEstado.en_camino ? "aviso" : undefined} valor={num(r.porEstado.en_camino)} detalle="con guía, sin entregar" alPulsar={() => alternar("en_camino")} activo={estado === "en_camino"} />
        <Indicador titulo="Entregados" icono={InventarioIcon} color="verde" punto={r.porEstado.entregado ? "exito" : undefined} valor={num(r.porEstado.entregado)} detalle={`${pct(r.entrega)} de lo que salió`} alPulsar={() => alternar("entregado")} activo={estado === "entregado"} />
        <Indicador titulo="Cancelados" icono={CerrarIcon} color="rojo" punto={r.porEstado.cancelado ? "peligro" : undefined} valor={num(r.porEstado.cancelado)} detalle={pct(r.cancelacion)} alPulsar={() => alternar("cancelado")} activo={estado === "cancelado"} />
        <Indicador titulo="Devoluciones" icono={DeshacerIcon} color="rojo" punto={r.porEstado.devuelto ? "peligro" : undefined} valor={num(r.porEstado.devuelto)} detalle={pct(r.devolucion)} alPulsar={() => alternar("devuelto")} activo={estado === "devuelto"} />
        <Indicador titulo="SKU sin vincular" icono={AlertaIcon} color="ambar" punto={sinVincular ? "aviso" : undefined} valor={num(sinVincular)} detalle="variantes de Shopify sin producto nuestro" href="/tienda-tiendas/productos" />
      </TableroIndicadores>

      <nav aria-label="Vistas de atención al cliente" className="-mt-2 flex flex-wrap items-center gap-1.5">
        <span className="mr-1 text-xs font-medium text-muted-foreground">Vistas</span>
        {[
          ...conteoVistas.slice(0, conteoVistas.findIndex((v) => v.id === "novedades") + 1),
          // «Programados» (30 nov 2026): los de «novedad» con la fecha que pidió el cliente, de la más próxima a la más lejana; no dependen del periodo.
          { id: "programados", etiqueta: "Programados", detalle: "el cliente lo quiere para una fecha: contactarlo cerca de esa fecha", n: programados.filas.length },
          ...conteoVistas.slice(conteoVistas.findIndex((v) => v.id === "novedades") + 1),
        ].map((v) => (
          <button
            key={v.id}
            type="button"
            onClick={() => alternarVista(v.id)}
            aria-pressed={vista === v.id}
            title={v.detalle}
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${
              vista === v.id ? "border-primario bg-primario text-white" : "border-border bg-card text-foreground hover:bg-primario-suave"
            }`}
          >
            {v.etiqueta}
            <span className={`tabular-nums ${vista === v.id ? "text-white/80" : v.n ? "text-primario" : "text-muted-foreground"}`}>{num(v.n)}</span>
          </button>
        ))}
        {/* «En Servientrega sin entregar» (11 dic 2026, pedido de Jhokser): para gestionarlos del más atrasado al más nuevo. No en Costa Rica (el despacho es Drop). */}
        {codigoPais !== PAIS_DE_DROP && codigoPais !== PAIS_DE_LILIBOT && (
        <button
          type="button"
          onClick={() => {
            setSoloChat(false);
            alternarVista("servientrega");
          }}
          aria-pressed={viendoServientrega && !soloChat}
          title="Con guía de Servientrega y sin entregar, del que lleva más tiempo al que menos"
          className={`inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${anilloFoco} ${viendoServientrega && !soloChat ? "border-primario bg-primario text-white" : "border-border bg-card text-foreground hover:bg-primario-suave"}`}
        >
          <EnvioIcon className="h-3.5 w-3.5" aria-hidden="true" />
          En Servientrega sin entregar
          <span className={`tabular-nums ${viendoServientrega && !soloChat ? "text-white/80" : enServientrega.length ? "font-bold text-primario" : "text-muted-foreground"}`}>{num(enServientrega.length)}</span>
        </button>
        )}
        <BotonSinResponder activo={soloChat} datos={pendientes} alPulsar={() => setSoloChat((x) => !x)} />
      </nav>

      {soloChat && <CasillaLeidos marcada={conLeidos} n={pendientes.leidos.length} alCambiar={setConLeidos} />}
      {soloChat &&
        conversaciones?.avisos.map((a) => (
          <p key={a} role="status" className="m-0 flex items-center gap-2 rounded-lg border border-border bg-card px-4 py-2 text-sm">
            <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-warning" />
            {a}
          </p>
        ))}
      {viendoServientrega && !soloChat ? (
        <EnServientregaLista
          filas={enServientrega}
          codigoPais={codigoPais}
          hoy={hoy}
          whatsapp={whatsappServientrega}
          alAbrir={(id, ids) => {
            setChatInicial(null);
            setOrden(ids);
            abrir(id);
          }}
        />
      ) : enProgramados && !soloChat ? (
        <ProgramadosLista
          filas={programados.filas}
          recuperadosMes={programados.recuperadosMes}
          perdidosMes={programados.perdidosMes}
          faltaMigracion={programados.faltaMigracion}
          hoy={hoy}
          codigoPais={codigoPais}
          verTienda={Object.keys(tiendas).length > 1}
          alAbrir={(id) => {
            setOrden(programados.filas.map((f) => f.ordenId));
            abrir(id);
          }}
        />
      ) : (
      <TablaDatos
        def={def}
        filas={filas}
        columnas={columnas}
        contexto={contexto}
        iconos={ICONOS}
        nombre={NOMBRE}
        claveFila={(p) => p.id}
        formatearTotal={(n) => formatearMoneda(n, codigoPais)}
        abrirFila={{
          etiqueta: (p) => (p.sinPedido ? `Abrir el chat de ${p.cliente}` : `Abrir el pedido ${p.numero}`),
          alAbrir: (p, ids) => {
            if (p.sinPedido) return setChatSuelto(p);
            setChatInicial(p.chat?.conversacion ?? null);
            // Los pedidos que llegan por la conexión propia de Shopify (sin datos de Finanzas) siguen en su página.
            if (!p.productosLista) return router.push(`/tienda-pedidos/${p.id}`);
            setOrden(ids.filter((x) => !x.startsWith("chat:")));
            abrir(p.id);
          },
        }}
        ariaLabel="Pedidos"
        anchoMinimo="56rem"
        aspecto="lista"
        densa
        asaColumnas
        encabezadoMayusculas
        vacio={soloChat ? (conversaciones ? "No hay chats esperando respuesta." : "Leyendo los chats…") : conectada ? "No hay pedidos en este periodo." : "Los pedidos aparecen aquí al conectar la tienda a Shopify."}
      />
      )}

      <EditorEtiquetasLista />
      <MarcarWhatsappLista alMarcar={pendientes.recargar} />
      <ChatSinPedido
        fila={chatSuelto}
        puedeEscribir={pendientes.puedeEscribir}
        alCerrar={() => {
          setChatSuelto(null);
          pendientes.recargar();
        }}
      />

      <FichaPedido
        chatInicial={chatInicial}
        id={abierto}
        orden={orden.length ? orden : filas.map((p) => p.id)}
        alCerrar={() => {
          setAbierto(null);
          marcarEnDireccion(null);
        }}
        alIr={abrir}
      />
    </div>
  );
}
