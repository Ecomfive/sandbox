// Cambios y reembolsos, flujo nuevo (28 dic 2026, pedido de María José con su PDF «Cambios y reembolsos en el sistema»). Reglas puras, sin base ni React:
//   * 4 solicitudes: Reembolso, Cambio, Retiro y Complemento (Faltante y Envío pasan a Complemento; la Garantía entra en Cambio).
//   * 7 estados que cambian solos con cada botón (`etapa`): Por validar → (Falta información) → Por preparar → Asignado → Hecho, y en los reembolsos
//     Por reembolsar → Pagado, enviar al cliente → Hecho. En Monday se sigue escribiendo la etiqueta de siempre (`estado`), para que el tablero no cambie.
//   * La cuenta de un solo cuadro: productos − penalización − envío (si se le cobra) − otras deducciones.
//   * El código de cada solicitud: 1234-CAM, 1234-COM, 1234-RET (y -CAM2 para un segundo cambio).

import { normalizar } from "@/lib/finanzas/clasificacion";

export type TipoSolicitud = "reembolso" | "cambio" | "retiro" | "complemento";

export const TIPOS_SOLICITUD: { clave: TipoSolicitud; nombre: string; color: string; que: string; sufijo: string }[] = [
  { clave: "reembolso", nombre: "Reembolso", color: "#784bd1", que: "Se le devuelve el dinero.", sufijo: "REE" },
  { clave: "cambio", nombre: "Cambio", color: "#5559df", que: "Recibe otro producto del mismo precio de venta.", sufijo: "CAM" },
  { clave: "retiro", nombre: "Retiro", color: "#037f4c", que: "Se recoge un producto y no se envía nada.", sufijo: "RET" },
  { clave: "complemento", nombre: "Complemento", color: "#ff6d3b", que: "Le llegó incompleto: se le envía lo que faltó.", sufijo: "COM" },
];

export const esTipoSolicitud = (v: unknown): v is TipoSolicitud => typeof v === "string" && TIPOS_SOLICITUD.some((t) => t.clave === v);
export const nombreTipo = (t: TipoSolicitud) => TIPOS_SOLICITUD.find((x) => x.clave === t)!.nombre;

/** La solicitud de una fila (también las viejas de Monday): Faltante y Envío son Complemento, la Garantía es Cambio. */
export function tipoDeSolicitud(tipos: string[]): TipoSolicitud | null {
  const t = (x: string) => tipos.includes(x);
  if (t("reembolso")) return "reembolso";
  if (t("cambio") || t("garantia")) return "cambio";
  if (t("complemento") || t("faltante") || t("envio")) return "complemento";
  if (t("retiro")) return "retiro";
  return null;
}

export type Etapa = "por_validar" | "falta_informacion" | "por_preparar" | "asignado" | "por_reembolsar" | "pagado" | "hecho";

export const ETAPAS: { clave: Etapa; nombre: string; color: string; quien: string; monday: string }[] = [
  { clave: "por_validar", nombre: "Por validar", color: "#579bfc", quien: "Despacho revisa las pruebas", monday: "En Proceso" },
  { clave: "falta_informacion", nombre: "Falta información", color: "#df2f4a", quien: "Atención al cliente la completa", monday: "Estancado" },
  { clave: "por_preparar", nombre: "Por preparar", color: "#fdab3d", quien: "Despacho imprime el ticket y la arma", monday: "En Proceso" },
  { clave: "asignado", nombre: "Asignado", color: "#784bd1", quien: "Va con el repartidor o con Servientrega", monday: "Asignado" },
  { clave: "por_reembolsar", nombre: "Por reembolsar", color: "#ff007f", quien: "Finanzas le paga al cliente", monday: "Esperando Comprobante de Reembolso" },
  { clave: "pagado", nombre: "Pagado, enviar al cliente", color: "#007eb5", quien: "Atención al cliente le manda el comprobante", monday: "Pagado Enviar al Cliente" },
  { clave: "hecho", nombre: "Hecho", color: "#00c875", quien: "Terminada", monday: "Hecho" },
];

export const esEtapa = (v: unknown): v is Etapa => typeof v === "string" && ETAPAS.some((e) => e.clave === v);
export const nombreEtapa = (e: Etapa) => ETAPAS.find((x) => x.clave === e)!.nombre;
export const colorEtapa = (e: Etapa) => ETAPAS.find((x) => x.clave === e)!.color;
/** La etiqueta de Monday que se escribe para una etapa (el tablero de Monday no cambia). */
export const estadoMondayDe = (e: Etapa) => ETAPAS.find((x) => x.clave === e)!.monday;

const igual = (a: string | null | undefined, b: string) => normalizar(a ?? "") === normalizar(b);

/**
 * La etapa de una solicitud a partir de la etiqueta de Monday (las viejas y lo que se cambie allá). Si la etapa actual ya corresponde a esa etiqueta, se
 * queda (En Proceso es Por validar y también Por preparar).
 */
export function etapaDeEstado(estado: string | null | undefined, actual: Etapa | null = null): Etapa {
  if (actual && igual(estadoMondayDe(actual), estado ?? "")) return actual;
  if (igual(estado, "Hecho")) return "hecho";
  if (igual(estado, "Asignado")) return "asignado";
  if (igual(estado, "Estancado")) return "falta_informacion";
  if (igual(estado, "Esperando Comprobante de Reembolso") || /NO SE RETIRA/.test(normalizar(estado ?? ""))) return "por_reembolsar";
  if (igual(estado, "Pagado Enviar al Cliente")) return "pagado";
  return "por_validar";
}

/** La etapa que se muestra: la guardada o, en las viejas, la que dice su etiqueta de Monday. */
export const etapaDeFila = (etapa: unknown, estado: string | null | undefined): Etapa => (esEtapa(etapa) ? etapa : etapaDeEstado(estado));

export type Seccion = "reembolsos" | "solicitudes" | "realizados";
export const SECCIONES: { clave: Seccion; nombre: string; color: string }[] = [
  { clave: "reembolsos", nombre: "Reembolsos", color: "#0086c0" },
  { clave: "solicitudes", nombre: "Solicitudes", color: "#579bfc" },
  { clave: "realizados", nombre: "Realizados", color: "#00c875" },
];
/** La sección de la pantalla: los reembolsos por pagar o pagados sin enviar van en Reembolsos hasta que atención al cliente toca «Enviar». */
export function seccionDe(e: Etapa): Seccion {
  if (e === "hecho") return "realizados";
  if (e === "por_reembolsar" || e === "pagado") return "reembolsos";
  return "solicitudes";
}

export interface Deduccion {
  monto: number;
  motivo: string;
}

export interface Cuenta {
  productos: number;
  penalizacion: number;
  envio: number;
  otras: number;
  total: number;
}

const redondo = (n: number) => Math.round(n * 100) / 100;

/**
 * La cuenta de la solicitud. En un reembolso es lo que se le devuelve: productos − penalización − envío (si se le cobra) − otras deducciones (nunca menos
 * de 0). En un cambio, retiro o complemento es lo que cobra el repartidor: penalización + envío (si se le cobra) + otras.
 */
export function cuentaSolicitud(d: { tipo: TipoSolicitud; productos: number; penalizacion: number; envio: number | null; envioCobrado: boolean; deducciones: Deduccion[] }): Cuenta {
  const envio = d.envioCobrado ? Math.max(0, d.envio ?? 0) : 0;
  const otras = d.deducciones.reduce((t, x) => t + Math.max(0, x.monto), 0);
  const penalizacion = Math.max(0, d.penalizacion);
  const productos = d.tipo === "reembolso" ? Math.max(0, d.productos) : 0;
  const total = d.tipo === "reembolso" ? Math.max(0, productos - penalizacion - envio - otras) : penalizacion + envio + otras;
  return { productos: redondo(productos), penalizacion: redondo(penalizacion), envio: redondo(envio), otras: redondo(otras), total: redondo(total) };
}

/** «#1234», cambio, 1 → «1234-CAM»; el segundo cambio, «1234-CAM2». */
export function codigoSolicitud(numero: string, tipo: TipoSolicitud, secuencia = 1): string {
  const n = numero.trim().toUpperCase().replace(/^#\s*/, "");
  const sufijo = TIPOS_SOLICITUD.find((t) => t.clave === tipo)!.sufijo;
  return `${n}-${sufijo}${secuencia > 1 ? secuencia : ""}`;
}

export const MAX_CAMBIOS_PEDIDO = 2;
export const PLAZO_DIAS = 10;

/** El aviso de los 10 días desde la entrega (solo avisa: con autorización se puede igual). */
export function avisoPlazo(dias: number | null): string | null {
  if (dias === null) return null;
  if (dias > PLAZO_DIAS) return `Se entregó hace ${dias} días: pasó el plazo de ${PLAZO_DIAS} días. Solo con autorización.`;
  return null;
}

export const BANCOS = ["Banco General", "Banistmo", "BAC Credomatic", "Banesco", "Caja de Ahorros", "Banco Nacional", "Global Bank", "Multibank", "St. Georges Bank", "Otro"];

export interface LineaElegida {
  producto: string;
  cantidad: number;
  precio: number | null;
}

export interface NuevaPlantilla {
  tipo: TipoSolicitud | null;
  /** Los productos del pedido marcados (lo que se reembolsa, se cambia, se retira o lo que faltó, según el tipo). */
  lineas: LineaElegida[];
  /** En un cambio, lo que se le envía. */
  enviar: LineaElegida[];
  causa: string | null;
  motivo: string;
  pruebas: number;
  penalizacion: number;
  penalizacionMotivo: string;
  deducciones: Deduccion[];
  pago: "transferencia" | "saldo" | null;
  banco: string;
  bancoOtro: string;
  tipoCuenta: string;
  numeroCuenta: string;
  titular: string;
  saldoPedido: string;
  saldoMonto: number | null;
  total: number;
}

const valor = (l: LineaElegida[]) => redondo(l.reduce((t, x) => t + (x.precio ?? 0) * x.cantidad, 0));

/** Lo que falta para crear la solicitud (o null si está completa). Las mismas reglas en el navegador y en el servidor. */
export function faltaEnPlantilla(d: NuevaPlantilla): string | null {
  if (!d.tipo) return "Elige qué solicitud es: reembolso, cambio, retiro o complemento.";
  if (!d.lineas.length) return d.tipo === "complemento" ? "Marca el producto que faltó." : "Marca al menos un producto del pedido.";
  if (d.tipo === "cambio") {
    if (!d.enviar.length) return "Elige lo que se le envía en el cambio.";
    if (d.lineas.some((l) => l.precio === null) || d.enviar.some((l) => l.precio === null)) return "Falta el precio de venta de algún producto: sin él no se puede comparar el cambio.";
    if (valor(d.lineas) !== valor(d.enviar)) return `Lo que se envía ($${valor(d.enviar).toFixed(2)}) tiene que tener el mismo precio de venta que lo que se cambia ($${valor(d.lineas).toFixed(2)}).`;
  }
  if (!d.causa) return "Elige el responsable: el cliente o la tienda.";
  if (!d.motivo.trim()) return "Escribe el motivo.";
  if (d.pruebas < 1) return "Agrega las pruebas: fotos, capturas o videos.";
  if (d.penalizacion > 0 && !d.penalizacionMotivo.trim()) return "Escribe el motivo de la penalización.";
  if (d.deducciones.some((x) => x.monto > 0 && !x.motivo.trim())) return "Cada deducción lleva su motivo.";
  if (d.tipo === "reembolso") {
    if (!d.pago) return "Elige cómo se le paga: transferencia o saldo a favor.";
    const transferir = d.pago === "transferencia" ? d.total : Math.max(0, redondo(d.total - (d.saldoMonto ?? 0)));
    if (d.pago === "saldo") {
      if (!d.saldoPedido.trim()) return "Escribe el pedido nuevo donde se usa el saldo a favor.";
      if (d.saldoMonto === null || d.saldoMonto <= 0) return "Escribe cuánto del saldo se usa en el pedido nuevo.";
      if (d.saldoMonto > d.total) return "El saldo que se usa no puede pasar del total a reembolsar.";
    }
    if (transferir > 0) {
      if (!d.banco) return "Elige el banco.";
      if (d.banco === "Otro" && !d.bancoOtro.trim()) return "Escribe cuál banco.";
      if (!d.tipoCuenta) return "Elige el tipo de cuenta: ahorro o corriente.";
      if (!/^[0-9-]{4,30}$/.test(d.numeroCuenta.replace(/\s/g, ""))) return "Escribe el número de cuenta (solo números y guiones).";
      if (!d.titular.trim()) return "Escribe el nombre del titular.";
    }
  }
  return null;
}

/** Los datos de pago como texto para `postventa_cuentas` (solo los ve Finanzas; se borran al terminar). */
export function textoCuenta(d: Pick<NuevaPlantilla, "pago" | "banco" | "bancoOtro" | "tipoCuenta" | "numeroCuenta" | "titular" | "saldoPedido" | "saldoMonto" | "total">): string {
  const banco = d.banco === "Otro" ? d.bancoOtro.trim() : d.banco;
  const transferir = d.pago === "saldo" ? Math.max(0, redondo(d.total - (d.saldoMonto ?? 0))) : d.total;
  const lineas: string[] = [];
  if (d.pago === "saldo") lineas.push(`Saldo a favor: $${(d.saldoMonto ?? 0).toFixed(2)} en el pedido ${d.saldoPedido.trim()}`);
  if (transferir > 0 && banco) lineas.push(`Transferencia: $${transferir.toFixed(2)}`, `Banco: ${banco}`, `Tipo de cuenta: ${d.tipoCuenta}`, `Número de cuenta: ${d.numeroCuenta.replace(/\s/g, "")}`, `Titular: ${d.titular.trim()}`);
  return lineas.join("\n");
}

/** Lo que Despacho decide al aprobar; qué etapa sigue. Retiro siempre se retira; el complemento no retira nada. */
export function seRetiraPorTipo(tipo: TipoSolicitud, decision: boolean | null): boolean | null {
  if (tipo === "retiro") return true;
  if (tipo === "complemento") return false;
  return decision;
}

/** La etapa después de aprobar: un reembolso pasa a Finanzas; lo demás se prepara para salir. */
export const etapaTrasAprobar = (tipo: TipoSolicitud): Etapa => (tipo === "reembolso" ? "por_reembolsar" : "por_preparar");

/** Si la solicitud necesita un reparto (algo se entrega o se retira). */
export const llevaReparto = (tipo: TipoSolicitud, seRetira: boolean | null) => tipo !== "reembolso" || seRetira === true;

/**
 * Si ya se puede cerrar (Hecho): se entregó lo que salía, llegó lo que volvía y, en un reembolso, se pagó y se le mandó el comprobante al cliente. Un
 * reembolso sin pagar nunca queda Hecho.
 */
export function listaParaHecho(d: { tipo: TipoSolicitud; seRetira: boolean | null; repartoEntregado: boolean; pagado: boolean; enviado: boolean }): boolean {
  const repartoListo = !llevaReparto(d.tipo, d.seRetira) || d.repartoEntregado;
  if (d.tipo === "reembolso") return d.pagado && d.enviado && repartoListo;
  return repartoListo;
}
