// El método de pago de un pedido en iComfly (29 dic 2026, pedido de Jhokser: #4030 de Kenku es de pago por adelantado —Bocas del Toro—, pero en iComfly seguía como «Contraentrega» y el bot le
// decía al cliente que pagaba al recibir). iComfly deja cambiar el método de pago de un pedido con `actualizar_pedido`; aquí se arma esa llamada leyendo el esquema de la función (los nombres
// de los parámetros no están documentados). Lógica pura, con su prueba. La llamada al conector vive en `pago-icomfly-servidor.ts`.

export interface HerramientaConEsquema {
  name: string;
  description?: string;
  inputSchema?: unknown;
}

/** Con qué se marca un pedido pagado por adelantado en iComfly: de sus métodos (Contraentrega, Nequi, Daviplata, Transferencia, Tarjeta, Efectivo, PayPal), el que no es de cobrar al recibir. */
export const METODO_ADELANTADO = "Transferencia";
export const METODO_CONTRA_ENTREGA = "Contraentrega";

type Propiedad = { type?: unknown; enum?: unknown };
const propiedades = (h: HerramientaConEsquema): Record<string, Propiedad> => {
  const s = h.inputSchema as { properties?: Record<string, Propiedad> } | null | undefined;
  return s && typeof s === "object" && s.properties && typeof s.properties === "object" ? s.properties : {};
};

const LLAVES_ID = ["order_id", "pedido_id", "id_pedido", "id"];
const LLAVES_METODO = ["payment_method", "metodo_pago", "metodo", "forma_pago", "paymentMethod"];

/** ¿El método dice «se cobra al recibir»? */
export const esContraEntrega = (metodo: string | null | undefined): boolean => /contra\s*entrega|contraentrega|cod\b|efectivo al recibir/i.test(String(metodo ?? ""));

/** Lo que iComfly dice que es el método de pago del pedido, a partir de la respuesta de `detalle_pedido` (busca por nombre en el pedido); null si no lo trae. */
export function metodoDePagoDe(datos: unknown): string | null {
  const buscar = (o: unknown, hondo: number): string | null => {
    if (!o || typeof o !== "object" || Array.isArray(o) || hondo > 3) return null;
    const r = o as Record<string, unknown>;
    for (const k of LLAVES_METODO) {
      const v = r[k];
      if (typeof v === "string" && v.trim()) return v.replace(/\s+/g, " ").trim().slice(0, 60);
    }
    for (const v of Object.values(r)) {
      const x = buscar(v, hondo + 1);
      if (x) return x;
    }
    return null;
  };
  return buscar(datos, 0);
}

/** El valor que se manda: si el esquema lista los métodos, el que se parece al pedido; si no, el nombre de siempre. null si la lista no tiene uno que sirva. */
export function valorDeMetodo(enumeracion: unknown, quiere: "adelantado" | "contra_entrega"): string | null {
  const defecto = quiere === "adelantado" ? METODO_ADELANTADO : METODO_CONTRA_ENTREGA;
  if (!Array.isArray(enumeracion) || !enumeracion.length) return defecto;
  const opciones = enumeracion.filter((v): v is string => typeof v === "string");
  const sirve = quiere === "adelantado" ? (v: string) => /transfer/i.test(v) : (v: string) => esContraEntrega(v);
  return opciones.find(sirve) ?? (quiere === "adelantado" ? (opciones.find((v) => /adelant|prepag|pagad/i.test(v)) ?? null) : null);
}

/** Los argumentos de `actualizar_pedido` para cambiar solo el método de pago, o por qué no se puede armar (con los nombres de sus parámetros, para ajustarlo). */
export function armarCambioDeMetodo(h: HerramientaConEsquema, p: { pedidoId: string; quiere: "adelantado" | "contra_entrega" }): { args: Record<string, unknown> } | { error: string } {
  const props = propiedades(h);
  const llaveId = LLAVES_ID.find((k) => k in props);
  const llaveMetodo = LLAVES_METODO.find((k) => k in props);
  if (!llaveId || !llaveMetodo) return { error: `«${h.name}» de iComfly no dice cómo cambiar el método de pago (parámetros: ${Object.keys(props).slice(0, 25).join(", ") || "ninguno"}).` };
  const valor = valorDeMetodo(props[llaveMetodo]?.enum, p.quiere);
  if (!valor) return { error: `iComfly no tiene un método de pago para eso entre: ${(props[llaveMetodo]?.enum as string[]).slice(0, 12).join(", ")}.` };
  return { args: { [llaveId]: p.pedidoId, [llaveMetodo]: valor } };
}
