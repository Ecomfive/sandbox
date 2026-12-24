// Pedidos Dropi › Resumen en dos columnas (19 dic 2026, pedido de María José): al ver un mes, a la izquierda los pedidos (por estado,
// % de entrega y las devoluciones que llegan a despacho) y a la derecha el dinero del cierre (ganancia, comisión B280, coste de productos),
// la billetera separada en gasto y no gasto y lo que hay que revisar antes de cerrar. Aquí se arman los renglones; la página les da formato.
// Puro, con prueba en `resumen-columnas.test.ts`.

import type { DevolucionesPorLlegada } from "./seguimiento-guias";
import { COMISION_B280, ESTADOS_PRIMERO, nombreEstado, type FormatoFila, type MesDropi } from "./resumen-mensual";

export interface LineaColumna {
  etiqueta: string;
  valor: number | null;
  formato: FormatoFila;
  /** `total`: en negrita; `detalle`: con sangría; `aviso`: algo para mirar (se resalta). */
  tipo?: "total" | "detalle" | "aviso";
  nota?: string;
  href?: string;
}

export interface BloqueColumna {
  titulo: string;
  nota?: string;
  lineas: LineaColumna[];
}

const r2 = (v: number) => Math.round(v * 100) / 100;

/**
 * Izquierda: los pedidos del mes. `sinLlegada` = devoluciones que no llegaron a despacho (Seguimiento); null si no se pudo leer. `llegadas` = las devoluciones
 * según la etiqueta «Dev Confirmada por Bodega» (solo Panamá, con la migración 1212); sin ellas se cuentan por el estado, sin decir que llegaron.
 */
export function columnaPedidos(m: MesDropi, sinLlegada: number | null, hrefSinLlegada?: string, llegadas: DevolucionesPorLlegada | null = null, hrefPorConfirmar?: string): BloqueColumna[] {
  const claves = Object.keys(m.estados).filter((e) => (m.estados[e] ?? 0) > 0);
  const otros = claves.filter((e) => !ESTADOS_PRIMERO.includes(e)).sort((a, b) => (m.estados[b] ?? 0) - (m.estados[a] ?? 0) || a.localeCompare(b));
  const estados = [...ESTADOS_PRIMERO.filter((e) => claves.includes(e)), ...otros];

  const devueltas = m.estados.DEVOLUCION ?? 0;
  const devolucionEnCamino = Object.entries(m.estados)
    .filter(([e]) => e.includes("DEVOLUCION") && e !== "DEVOLUCION")
    .reduce((s, [, n]) => s + n, 0);

  const NOTA_CAMINO = "En proceso, en ruta o en la bodega de la transportadora: todavía no llegan.";
  const devoluciones: LineaColumna[] = llegadas
    ? [
        { etiqueta: "Llegaron a bodega (confirmadas)", valor: llegadas.confirmadas, formato: "entero", tipo: "total", nota: "Con la etiqueta «Dev Confirmada por Bodega» de Dropi: despacho las escaneó." },
        { etiqueta: "Por confirmar", valor: llegadas.porConfirmar, formato: "entero", tipo: llegadas.porConfirmar > 0 ? "aviso" : "detalle", ...(hrefPorConfirmar ? { href: hrefPorConfirmar } : {}), nota: "Dropi las da por devueltas, pero sin esa etiqueta." },
        ...(llegadas.sinLeer > 0 ? [{ etiqueta: "Sin leer la etiqueta en Dropi", valor: llegadas.sinLeer, formato: "entero", tipo: "aviso", nota: "Se leen con «Traer historial completo» en Actualizar Dropi (pedidos desde septiembre de 2026)." } satisfies LineaColumna] : []),
        { etiqueta: "Devolución en camino", valor: llegadas.enCamino, formato: "entero", tipo: "detalle", nota: NOTA_CAMINO },
        { etiqueta: "Regresan a Dropi (B280)", valor: llegadas.aDropi, formato: "entero", tipo: "detalle", nota: "Salieron de la bodega de Dropi: no llegan a la nuestra." },
      ]
    : [
        { etiqueta: "En estado Devolución", valor: devueltas, formato: "entero", tipo: "total", nota: "Dropi las da por devueltas. Las de la B280 regresan a Dropi." },
        { etiqueta: "Devolución en camino", valor: devolucionEnCamino, formato: "entero", tipo: "detalle", nota: NOTA_CAMINO },
      ];
  if (sinLlegada !== null) {
    devoluciones.push({ etiqueta: "Con más de 30 días sin llegar", valor: sinLlegada, formato: "entero", tipo: sinLlegada > 0 ? "aviso" : "detalle", ...(hrefSinLlegada ? { href: hrefSinLlegada } : {}), nota: "Dropi todavía las tiene en camino de vuelta." });
  }

  return [
    {
      titulo: "Pedidos del mes",
      nota: "Por la fecha del pedido. No cuentan los cancelados ni los rechazados.",
      lineas: [
        { etiqueta: "Pedidos del mes", valor: m.pedidos, formato: "entero", tipo: "total" },
        ...estados.map((e): LineaColumna => ({ etiqueta: nombreEstado(e), valor: m.estados[e] ?? 0, formato: "entero", tipo: "detalle" })),
        { etiqueta: "% de entrega", valor: m.pedidos ? m.entregados / m.pedidos : null, formato: "porcentaje", tipo: "total", nota: "Entregados ÷ pedidos del mes." },
        { etiqueta: "Cancelados", valor: m.cancelados, formato: "entero", tipo: "detalle", nota: "No cuentan como pedido." },
        { etiqueta: "Rechazados", valor: m.rechazados, formato: "entero", tipo: "detalle", nota: "No cuentan como pedido." },
      ],
    },
    { titulo: "Devoluciones", nota: llegadas ? "Según la etiqueta que Dropi pone al escanearlas en despacho." : "Según el estado de Dropi.", lineas: devoluciones },
  ];
}

/** Derecha: el dinero del cierre y la billetera separada en gasto y no gasto. */
export function columnaDinero(m: MesDropi): BloqueColumna[] {
  const gastoGarantia = m.flete_garantia + m.flete_recoleccion_garantia + m.devolucion_garantia + m.indemnizaciones + m.otras_salidas_guia;
  const gasto = gastoGarantia + m.otros_cobros_sin_guia;

  const cierre: LineaColumna[] = [
    { etiqueta: "Ganancia de entregados", valor: r2(m.ganancia_entregados), formato: "dinero", tipo: "detalle" },
    { etiqueta: "Ganancia de otros estados", valor: r2(m.ganancia_otros), formato: "dinero", tipo: "detalle" },
    { etiqueta: "Ganancia total", valor: r2(m.ganancia_entregados + m.ganancia_otros), formato: "dinero", tipo: "total" },
    { etiqueta: "Comisión B280", valor: r2(m.ordenes_b280 * COMISION_B280), formato: "dinero", tipo: "total", nota: `${m.ordenes_b280.toLocaleString("es")} órdenes a ${COMISION_B280.toFixed(2)} cada una.` },
  ];
  if (m.coste_productos === undefined) cierre.push({ etiqueta: "Coste de productos entregados", valor: null, formato: "dinero", tipo: "total", nota: "Lo ven quienes tienen Costos de producto (solo Panamá)." });
  else {
    cierre.push({ etiqueta: "Coste de productos entregados", valor: r2(m.coste_productos), formato: "dinero", tipo: "total" });
    if ((m.unidades_sin_costo ?? 0) > 0) cierre.push({ etiqueta: "Unidades sin costo", valor: m.unidades_sin_costo ?? 0, formato: "entero", tipo: "aviso", nota: "El coste queda incompleto: se corrigen en Costos del mes." });
    if ((m.entregados_sin_detalle ?? 0) > 0) cierre.push({ etiqueta: "Entregados sin el detalle de sus productos", valor: m.entregados_sin_detalle ?? 0, formato: "entero", tipo: "aviso", nota: "Faltan por leer de Dropi: su coste no está en el total." });
  }
  if (m.entregados_sin_pago > 0) cierre.push({ etiqueta: "Entregados que Dropi todavía no pagó", valor: m.entregados_sin_pago, formato: "entero", tipo: "detalle", nota: "Su ganancia entra cuando Dropi los pague." });

  return [
    { titulo: "Dinero del cierre", nota: "Lo que Dropi acreditó por los pedidos del mes.", lineas: cierre },
    {
      titulo: "Billetera: lo que es gasto",
      nota: "Por la fecha del cobro.",
      lineas: [
        { etiqueta: "Total compensación por garantía", valor: r2(gastoGarantia), formato: "dinero", tipo: "detalle", nota: "La suma de los cinco renglones de abajo." },
        { etiqueta: "Flete por garantía", valor: r2(m.flete_garantia), formato: "dinero", tipo: "detalle" },
        { etiqueta: "Flete por recolección de garantía", valor: r2(m.flete_recoleccion_garantia), formato: "dinero", tipo: "detalle" },
        { etiqueta: "Devolución de dinero por garantía", valor: r2(m.devolucion_garantia), formato: "dinero", tipo: "detalle" },
        { etiqueta: "Indemnizaciones", valor: r2(m.indemnizaciones), formato: "dinero", tipo: "detalle" },
        { etiqueta: "Otras salidas con guía", valor: r2(m.otras_salidas_guia), formato: "dinero", tipo: "detalle", nota: "Correcciones de estado de guía y reversos de órdenes." },
        { etiqueta: "Otros cobros sin guía (almacenamiento, stand…)", valor: r2(m.otros_cobros_sin_guia), formato: "dinero", tipo: "detalle" },
        { etiqueta: "Total gasto", valor: r2(gasto), formato: "dinero", tipo: "total" },
      ],
    },
    {
      titulo: "Billetera: lo que no es gasto",
      nota: "Por la fecha del movimiento.",
      lineas: [
        { etiqueta: "Pagos de ganancia recibidos", valor: r2(m.pagos_ganancia), formato: "dinero", tipo: "detalle" },
        { etiqueta: "Retiros de saldo", valor: r2(m.retiros), formato: "dinero", tipo: "detalle" },
        { etiqueta: "Pagos internacionales", valor: r2(m.pagos_internacionales), formato: "dinero", tipo: "detalle" },
        { etiqueta: "Transferencias de billetera enviadas", valor: r2(m.transferencias_enviadas), formato: "dinero", tipo: "detalle" },
        { etiqueta: "Otras entradas (referidos, reintegros)", valor: r2(m.otras_entradas), formato: "dinero", tipo: "detalle" },
      ],
    },
  ];
}
