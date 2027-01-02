// Desempeño › Dashboard de tienda, «Todas las tiendas» (13 nov 2026, pedido de Hernán; rehecho el 1 ene 2027): las cuentas de cada tienda para compararlas y
// dibujarlas, sin base ni React, con prueba (`tablero-tiendas.test.ts`). Una tienda nueva aparece sola.

import { diaPanama, pedidosPorDia, resumirPedidos, type PedidoResumen, type Resumen } from "./resumen";

export interface ResumenTienda {
  id: string;
  nombre: string;
  actual: Resumen;
  anterior: Resumen;
  /** Pedidos por día del periodo, en orden (los días sin pedidos en 0). */
  dias: { dia: string; pedidos: number }[];
  /** Pedidos esperando confirmación (estado «Por confirmar»). */
  porConfirmar: number;
}

/** Las cuentas de una tienda: los pedidos del periodo y los del periodo anterior (los que caen antes de `desde`). `desdeGrafica` evita dibujar años vacíos con «Todo». */
export function resumirTienda(t: { id: string; nombre: string }, pedidos: (PedidoResumen & { creado: string })[], desde: string, hasta: string, desdeGrafica = desde): ResumenTienda {
  const actuales = pedidos.filter((p) => diaPanama(p.creado) >= desde && diaPanama(p.creado) <= hasta);
  const actual = resumirPedidos(actuales);
  return {
    id: t.id,
    nombre: t.nombre,
    actual,
    anterior: resumirPedidos(pedidos.filter((p) => diaPanama(p.creado) < desde)),
    dias: pedidosPorDia(actuales, desdeGrafica > desde ? desdeGrafica : desde, hasta),
    porConfirmar: actual.porEstado.nuevo,
  };
}

const fecha = (dia: string, opciones: Intl.DateTimeFormatOptions) => new Date(`${dia}T12:00:00Z`).toLocaleDateString("es-PA", { ...opciones, timeZone: "UTC" });

/** Los puntos de la gráfica: por día hasta dos meses, por semana hasta un año y por mes de ahí en adelante, para que las columnas se distingan. */
export function juntarDias(dias: { dia: string; pedidos: number }[]): { paso: "día" | "semana" | "mes"; puntos: { etiqueta: string; corta: string; pedidos: number }[] } {
  const corta = (d: string) => fecha(d, { day: "numeric", month: "short" });
  if (dias.length <= 62) return { paso: "día", puntos: dias.map((d) => ({ etiqueta: corta(d.dia), corta: corta(d.dia), pedidos: d.pedidos })) };
  const porMes = dias.length > 366;
  const grupos: { dia: string; pedidos: number }[] = [];
  dias.forEach((d, i) => {
    const nuevo = porMes ? grupos.at(-1)?.dia.slice(0, 7) !== d.dia.slice(0, 7) : i % 7 === 0;
    if (nuevo) grupos.push({ dia: d.dia, pedidos: d.pedidos });
    else grupos.at(-1)!.pedidos += d.pedidos;
  });
  if (porMes) return { paso: "mes", puntos: grupos.map((g) => ({ etiqueta: fecha(g.dia, { month: "long", year: "numeric" }), corta: fecha(g.dia, { month: "short", year: "2-digit" }), pedidos: g.pedidos })) };
  return { paso: "semana", puntos: grupos.map((g) => ({ etiqueta: `semana del ${corta(g.dia)}`, corta: corta(g.dia), pedidos: g.pedidos })) };
}
