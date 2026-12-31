// App del delivery › Cómo pagar (28 dic 2026, pedido de María José; diseño en su PDF «Deliveries 8 Cómo pagar»): lo que el repartidor le muestra al
// cliente para pagar —el QR de Yappy y la cuenta para transferencia— según la tienda del pedido. Oferfy y Kenku cobran a Oceans (Yappy + Banco General);
// Nuvo no cobra por Yappy (cuenta de BAC); ClickSi tiene su propio QR y su cuenta. Lo edita Administración en Envíos Delivery › Cuentas de repartidores
// (tabla `despacho_como_pagar`, migración 1244); sin la migración, la app usa lo de aquí. Reglas puras, con prueba.

export type GrupoPago = "oferfy_kenku" | "nuvo" | "clicksi";
export const GRUPOS_PAGO: GrupoPago[] = ["oferfy_kenku", "nuvo", "clicksi"];
export const esGrupoPago = (v: unknown): v is GrupoPago => typeof v === "string" && (GRUPOS_PAGO as string[]).includes(v);

export interface CuentaPago {
  grupo: GrupoPago;
  /** «Oferfy y Kenku», «Nuvo», «ClickSi». */
  nombre: string;
  /** Si esa tienda cobra por Yappy (Nuvo no: tampoco sale como forma de pago al entregar). */
  yappy: boolean;
  yappyUsuario: string | null;
  /** La imagen del QR: «publico:/ruta» (archivo del sistema) o «storage:ruta» (subida por Administración). */
  qrRuta: string | null;
  banco: string | null;
  tipoCuenta: string | null;
  numero: string | null;
  titular: string | null;
  /** El aviso en rojo debajo de la cuenta («¿El cliente no tiene BAC? Pídele que haga ACH Express.»); vacío = el de siempre. */
  aviso: string | null;
}

/** Lo de siempre (lo que pasó María José el 28 dic 2026). La cuenta de ClickSi queda vacía hasta que la pasen. */
export const CUENTAS_BASE: Record<GrupoPago, CuentaPago> = {
  oferfy_kenku: {
    grupo: "oferfy_kenku",
    nombre: "Oferfy y Kenku",
    yappy: true,
    yappyUsuario: "@oceansecommerce",
    qrRuta: "publico:/deliveries/qr-oceans.png",
    banco: "Banco General",
    tipoCuenta: "ahorros",
    numero: "04-03-97-403755-4",
    titular: "Oceans Ecommerce, S.A.",
    aviso: null,
  },
  nuvo: { grupo: "nuvo", nombre: "Nuvo", yappy: false, yappyUsuario: null, qrRuta: null, banco: "BAC", tipoCuenta: "ahorros", numero: "115763500", titular: "Oceans Ecommerce, S.A.", aviso: null },
  clicksi: { grupo: "clicksi", nombre: "ClickSi", yappy: true, yappyUsuario: "@TiendasMRD", qrRuta: "publico:/deliveries/qr-clicksi.png", banco: null, tipoCuenta: null, numero: null, titular: null, aviso: null },
};

/** El único grupo de un espacio nuevo (30 dic 2026): sus clientes nunca ven la cuenta del Espacio 1. Vacía hasta que su administrador la llene. */
export const GRUPO_ESPACIO_NUEVO: GrupoPago = "oferfy_kenku";
export const CUENTA_ESPACIO_NUEVO: CuentaPago = { grupo: GRUPO_ESPACIO_NUEVO, nombre: "Tu tienda", yappy: true, yappyUsuario: null, qrRuta: null, banco: null, tipoCuenta: null, numero: null, titular: null, aviso: null };

/** Lo que se muestra mientras no hay nada guardado: en el Espacio 1, lo de siempre; en otro, la cuenta vacía para todas sus tiendas. */
export const cuentasDeInicio = (principal: boolean): Record<GrupoPago, CuentaPago> =>
  principal ? { ...CUENTAS_BASE } : { oferfy_kenku: CUENTA_ESPACIO_NUEVO, nuvo: CUENTA_ESPACIO_NUEVO, clicksi: CUENTA_ESPACIO_NUEVO };

/** El grupo de pago de una tienda («OFERFY» y «KENKU» → oferfy_kenku). Una tienda que no es de estas, con Oceans. */
export function grupoDeTienda(tienda: string | null | undefined): GrupoPago {
  const t = (tienda ?? "").trim().toUpperCase();
  if (t === "NUVO") return "nuvo";
  if (t === "CLICKSI") return "clicksi";
  return "oferfy_kenku";
}

/** Un botón de «Cómo pagar»: una tienda (con su color) y la cuenta a la que cobra. */
export interface OpcionPago {
  tienda: string;
  titulo: string;
  grupo: GrupoPago;
}
export const TIENDAS_PAGO: OpcionPago[] = [
  { tienda: "OFERFY", titulo: "Oferfy", grupo: "oferfy_kenku" },
  { tienda: "KENKU", titulo: "Kenku", grupo: "oferfy_kenku" },
  { tienda: "NUVO", titulo: "Nuvo", grupo: "nuvo" },
  { tienda: "CLICKSI", titulo: "ClickSi", grupo: "clicksi" },
];

/** Las tiendas de `?t=`: «KENKU» o, en una entrega con varios pedidos, «KENKU,NUVO». Vacío = no dice ninguna conocida. */
export function tiendasDeConsulta(t: unknown): string[] {
  const pedidas = typeof t === "string" ? t.toUpperCase().split(",").map((x) => x.trim()) : [];
  return TIENDAS_PAGO.map((x) => x.tienda).filter((x) => pedidas.includes(x));
}

/**
 * Los botones de «Cómo pagar» (31 dic 2026, pedido de María José): desde el menú, una por tienda; desde un pedido, solo la de ese pedido, para que nadie
 * cobre, por ejemplo, un Yappy en Nuvo. Con una sola cuenta (otro espacio) o una tienda sin cuenta propia, la cuenta del pedido.
 */
export function opcionesDePago(cuentas: readonly Pick<CuentaPago, "grupo" | "nombre">[], delPedido: { tiendas: string[]; grupo: GrupoPago } | null): OpcionPago[] {
  const deCuenta = (c: Pick<CuentaPago, "grupo" | "nombre">): OpcionPago => ({ tienda: "", titulo: c.nombre, grupo: c.grupo });
  if (cuentas.length <= 1) return cuentas.map(deCuenta);
  const todas = TIENDAS_PAGO.filter((x) => cuentas.some((c) => c.grupo === x.grupo));
  if (!delPedido) return todas;
  const suyas = todas.filter((x) => delPedido.tiendas.includes(x.tienda));
  return suyas.length ? suyas : cuentas.filter((c) => c.grupo === delPedido.grupo).map(deCuenta);
}

/** Si se le puede cobrar con el punto de venta de Oceans: en todas menos ClickSi, que es otra empresa. */
export const cobraConPuntoDeVenta = (grupo: GrupoPago): boolean => grupo !== "clicksi";

/** El aviso en rojo: el escrito por Administración o «¿El cliente no tiene {banco}? Pídele que haga ACH Express.». */
export function avisoDe(c: Pick<CuentaPago, "aviso" | "banco">): string | null {
  if (c.aviso?.trim()) return c.aviso.trim();
  return c.banco?.trim() ? `¿El cliente no tiene ${c.banco.trim()}? Pídele que haga ACH Express.` : null;
}

/** Los datos para compartir por WhatsApp (el repartidor los manda al cliente). */
export function textoParaCompartir(c: CuentaPago): string {
  const lineas = [`Datos para pagar tu pedido de ${c.nombre}:`];
  if (c.yappy && c.yappyUsuario) lineas.push(`• Yappy: ${c.yappyUsuario}`);
  if (c.numero) {
    lineas.push(`• Transferencia: ${[c.banco, c.tipoCuenta].filter(Boolean).join(", ")}`);
    lineas.push(`  Cuenta: ${c.numero}`);
    if (c.titular) lineas.push(`  A nombre de: ${c.titular}`);
    const aviso = avisoDe(c);
    if (aviso && c.banco) lineas.push(`  Si tu banco no es ${c.banco}, hazlo por ACH Express.`);
  }
  if (!c.yappy) lineas.push(`${c.nombre} no cobra por Yappy: efectivo o transferencia.`);
  return lineas.join("\n");
}

const texto = (v: unknown, max: number) => {
  const t = String(v ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
  return t || null;
};

/** Una fila de `despacho_como_pagar` (o lo que manda el formulario) ya limpia, sobre lo de siempre. */
export function leerCuenta(grupo: GrupoPago, r: Record<string, unknown> | null | undefined, base: CuentaPago = CUENTAS_BASE[grupo]): CuentaPago {
  if (!r) return base;
  return {
    grupo,
    nombre: texto(r.nombre, 60) ?? base.nombre,
    yappy: r.yappy === undefined || r.yappy === null ? base.yappy : r.yappy === true || r.yappy === "true" || r.yappy === "on",
    yappyUsuario: texto(r.yappy_usuario, 60),
    qrRuta: texto(r.qr_ruta, 300),
    banco: texto(r.banco, 60),
    tipoCuenta: texto(r.tipo_cuenta, 30),
    numero: texto(r.numero, 40),
    titular: texto(r.titular, 120),
    aviso: texto(r.aviso, 200),
  };
}
