// Por dónde entró cada pedido (1 dic 2026, pedido de Jhokser). A todos los clientes se les escribe por iComfly, así que quién gestionó el chat no dice nada: cuenta **quién creó el pedido**.
//
//   · «whatsapp»: el cliente escribió desde cero y de la conversación salió el pedido (lo agendó el bot o una persona desde iComfly). iComfly lo marca: la etiqueta «chatbot» o «icomfly», o la nota
//     «Pedido #… - Venta por bot - WhatsApp …» (que el sistema guarda en `tienda_notas_bot` antes de quitarla de Shopify).
//   · «página»: lo creó la página de la tienda (el formulario de contra entrega); después solo se le mandan los mensajes de confirmación.
//
// Un pedido que **reemplaza** a otro anulado del mismo cliente (iComfly o una asesora lo vuelven a crear para corregirlo) conserva el origen del primero. Lógica pura, con prueba.

/** Cuántos días antes puede haberse anulado el pedido que este reemplaza. */
export const DIAS_REEMPLAZO = 3;

export type Origen = "bot" | "shopify";

/** ¿El pedido trae la marca de haberse creado desde el chat? */
export function marcaDeChat(etiquetas: readonly string[], nota: string | null | undefined, enNotasBot: boolean): boolean {
  return enNotasBot || etiquetas.some((e) => /^\s*(chatbot|icomfly)\s*$/i.test(e)) || /venta\s+por\s+bot/i.test(nota ?? "");
}

export interface PedidoDeOrigen {
  id: string;
  tienda: string;
  /** ISO de cuando entró. */
  creado: string;
  /** El teléfono normalizado del cliente (o null: sin él no se sabe si reemplaza a otro). */
  cliente: string | null;
  chat: boolean;
  anulado: boolean;
}

/** El origen de cada pedido («bot» = WhatsApp, «shopify» = la página), con los reemplazos. */
export function origenDePedidos(pedidos: readonly PedidoDeOrigen[]): Map<string, Origen> {
  const salida = new Map<string, Origen>();
  /** El último pedido de cada cliente en cada tienda, del más viejo al más nuevo. */
  const anterior = new Map<string, { creado: number; anulado: boolean; origen: Origen }>();
  for (const p of [...pedidos].sort((a, b) => a.creado.localeCompare(b.creado) || a.id.localeCompare(b.id))) {
    const clave = p.cliente ? `${p.tienda}|${p.cliente}` : null;
    const antes = clave ? anterior.get(clave) : undefined;
    const reemplaza = !!antes && antes.anulado && Date.parse(p.creado) - antes.creado <= DIAS_REEMPLAZO * 86_400_000;
    const origen: Origen = reemplaza ? antes.origen : p.chat ? "bot" : "shopify";
    salida.set(p.id, origen);
    if (clave) anterior.set(clave, { creado: Date.parse(p.creado), anulado: p.anulado, origen });
  }
  return salida;
}

export interface CuentaOrigen {
  whatsapp: number;
  pagina: number;
}

/** Cuántos pedidos entraron por cada lado (los del Excel, sin origen, no cuentan). */
export function contarOrigen(pedidos: readonly { entrada?: Origen | null }[]): CuentaOrigen {
  const c = { whatsapp: 0, pagina: 0 };
  for (const p of pedidos) {
    if (p.entrada === "bot") c.whatsapp++;
    else if (p.entrada === "shopify") c.pagina++;
  }
  return c;
}
