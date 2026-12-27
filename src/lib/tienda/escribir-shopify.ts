// Escribir en Shopify desde el sistema (19 nov 2026, etapa 1: etiquetas del pedido). Busca el pedido por su número («#1734»), le agrega o quita
// etiquetas con `tagsAdd`/`tagsRemove` (solo tocan las etiquetas nombradas: no pisa las que otra persona o una app pusieron mientras tanto) y devuelve
// cómo quedaron en Shopify. Necesita que la tienda haya aprobado `write_orders` en su app; si no, lanza el error en palabras del equipo. Solo servidor.

import { notaConCambioDeDireccion } from "./direccion-nota";
import { mismaNota } from "./nota-shopify";
import type { EnvioShopify } from "./envio-drop";
import { accesoDeApp, olvidarAcceso, puedeEscribirPedidos, type AppTienda } from "./shopify-app";

const VERSION_API = "2026-07";

type Respuesta<T> = { data?: T; errors?: { message: string; extensions?: { code?: string } }[] };

export async function graphql<T>(app: AppTienda, token: string, query: string, variables: Record<string, unknown>): Promise<T> {
  const r = await fetch(`https://${app.dominio}/admin/api/${VERSION_API}/graphql.json`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Shopify-Access-Token": token, Accept: "application/json" },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(20_000),
  });
  const cuerpo = (await r.json().catch(() => ({}))) as Respuesta<T>;
  const denegado = r.status === 403 || (cuerpo.errors ?? []).some((e) => e.extensions?.code === "ACCESS_DENIED");
  if (denegado) throw new Error(`Shopify no deja cambiar pedidos de ${app.tienda}: falta aprobar el permiso write_orders de la app en la tienda.`);
  if (!r.ok || cuerpo.errors?.length || !cuerpo.data) throw new Error(`Shopify no respondió bien (${cuerpo.errors?.[0]?.message ?? `HTTP ${r.status}`}).`);
  return cuerpo.data;
}

/** El token con permiso de escritura: si el guardado no lo trae (se aprobó después), pide uno nuevo una vez. */
async function tokenConEscritura(app: AppTienda): Promise<string> {
  let acceso = await accesoDeApp(app);
  if (puedeEscribirPedidos(acceso.scope)) return acceso.token;
  olvidarAcceso(app);
  acceso = await accesoDeApp(app);
  if (puedeEscribirPedidos(acceso.scope)) return acceso.token;
  throw new Error(`La app de Shopify de ${app.tienda} todavía no tiene permiso para cambiar pedidos (write_orders). Hay que agregarlo en el Dev Dashboard y aprobarlo en la tienda.`);
}

const sinNumeral = (n: string) => n.replace(/^#/, "").trim();

/** El pedido en Shopify por su número, o lanza si no está. */
/**
 * El id de Shopify de cada pedido ya buscado (tienda + número), mientras viva el servidor: el id de un pedido no cambia, así que la segunda acción sobre el
 * mismo pedido (confirmar y después levantar la espera, cambiar etiquetas otra vez) no lo vuelve a buscar (5 dic 2026, las asesoras: «tarda mucho en
 * confirmar»). Las etiquetas no se guardan: se leen siempre.
 */
const idsPorNumero = new Map<string, string>();
const MAX_IDS_GUARDADOS = 5000;

export async function buscarPedido(app: AppTienda, token: string, numero: string): Promise<{ id: string; tags: string[] }> {
  const n = sinNumeral(numero);
  if (!n || n.length > 40) throw new Error("El pedido no tiene número de Shopify.");
  const llave = `${app.dominio}|${n}`;
  const guardado = idsPorNumero.get(llave);
  if (guardado) {
    const d = await graphql<{ order: { id: string; tags: string[] } | null }>(app, token, "query($id: ID!) { order(id: $id) { id tags } }", { id: guardado });
    if (d.order) return d.order;
    idsPorNumero.delete(llave);
  }
  // Primero «#1001», que es como Shopify nombra los pedidos (antes se probaba primero «1001» y casi siempre hacían falta dos consultas).
  for (const q of [`name:#${n}`, `name:${n}`]) {
    const d = await graphql<{ orders: { nodes: { id: string; name: string; tags: string[] }[] } }>(
      app,
      token,
      "query($q: String!) { orders(first: 5, query: $q) { nodes { id name tags } } }",
      { q },
    );
    const p = d.orders.nodes.find((x) => sinNumeral(x.name) === n);
    if (p) {
      if (idsPorNumero.size >= MAX_IDS_GUARDADOS) idsPorNumero.clear();
      idsPorNumero.set(llave, p.id);
      return { id: p.id, tags: p.tags };
    }
  }
  // Respaldo (17 dic 2026, Nuvo #45918: «No se encontró el pedido» al editar la dirección de un pedido que sí estaba en Shopify): el buscador de Shopify (`query:`) tarda en indexar un
  // pedido reciente, pero la lista de los últimos pedidos NO pasa por el buscador, así que lo ve enseguida. Se miran los 250 más nuevos (en una tienda de ~60 pedidos al día son
  // cuatro días: lo más viejo que eso ya está en el buscador).
  const recientes = await graphql<{ orders: { nodes: { id: string; name: string; tags: string[] }[] } }>(
    app,
    token,
    "query { orders(first: 250, sortKey: CREATED_AT, reverse: true) { nodes { id name tags } } }",
    {},
  );
  const reciente = recientes.orders.nodes.find((x) => sinNumeral(x.name) === n);
  if (reciente) {
    if (idsPorNumero.size >= MAX_IDS_GUARDADOS) idsPorNumero.clear();
    idsPorNumero.set(llave, reciente.id);
    return { id: reciente.id, tags: reciente.tags };
  }
  throw new Error(`No se encontró el pedido #${n} en Shopify de ${app.tienda}.`);
}

/** El pedido en Shopify (su id y sus etiquetas de ahora), para hacer después varias cosas sin volver a buscarlo. */
export async function pedidoEnShopify(app: AppTienda, numero: string): Promise<{ id: string; tags: string[] }> {
  return buscarPedido(app, await tokenConEscritura(app), numero);
}

/** El id del pedido que trae el aviso de Shopify («gid://shopify/Order/123»), o null. */
export function idDeOrden(orden: Record<string, unknown>): string | null {
  const g = typeof orden.admin_graphql_api_id === "string" ? orden.admin_graphql_api_id : typeof orden.id === "number" || typeof orden.id === "string" ? `gid://shopify/Order/${orden.id}` : "";
  return /^gid:\/\/shopify\/Order\/\d+$/.test(g) ? g : null;
}

/**
 * El pedido por su id si se sabe, o buscado por su número. El buscador de Shopify tarda en ver un pedido recién creado: con el número, un pedido nuevo salía
 * «No se encontró» y no quedaba «En espera» (1 dic 2026: 324 de 382 desde el 28 nov).
 */
async function elPedido(app: AppTienda, token: string, numero: string, id?: string | null | { id: string; tags: string[] }): Promise<{ id: string; tags: string[] }> {
  // Ya leído en esta misma acción (`pedidoEnShopify`): no se vuelve a pedir.
  if (id && typeof id === "object") return id;
  if (!id) return buscarPedido(app, token, numero);
  const d = await graphql<{ order: { id: string; tags: string[] } | null }>(app, token, "query($id: ID!) { order(id: $id) { id tags } }", { id });
  return d.order ?? buscarPedido(app, token, numero);
}

/**
 * Agrega y quita etiquetas de un pedido en Shopify. Lanza el error en palabras si no se pudo cambiar nada (sin permiso, pedido que no está): en ese caso
 * no cambió nada. Si una parte entró y la otra no (se agregó pero no se pudo quitar), devuelve cómo quedó allá y el error, para guardar lo que sí cambió.
 */
export async function cambiarEtiquetasEnShopify(
  app: AppTienda,
  numero: string,
  agregar: string[],
  quitar: string[],
  id?: string | null | { id: string; tags: string[] },
): Promise<{ etiquetas: string[]; error: string | null }> {
  const token = await tokenConEscritura(app);
  const pedido = await elPedido(app, token, numero, id);
  let tags = pedido.tags;
  let cambio = false;
  type Mut = { node: { tags?: string[] } | null; userErrors: { message: string }[] };
  // Shopify no distingue mayúsculas: «Confirmado» hay que quitarla antes de poner «CONFIRMADO» (al revés se irían las dos). El resto se quita al final,
  // para que un fallo a medias deje el pedido con etiquetas de más y no sin las suyas.
  const nuevas = new Set(agregar.map((e) => e.trim().toLowerCase()));
  const seRenombran = quitar.filter((e) => nuevas.has(e.trim().toLowerCase()));
  for (const [nombre, lista] of [
    ["tagsRemove", seRenombran],
    ["tagsAdd", agregar],
    ["tagsRemove", quitar.filter((e) => !seRenombran.includes(e))],
  ] as const) {
    if (!lista.length) continue;
    try {
      const d = await graphql<Record<string, Mut>>(
        app,
        token,
        `mutation($id: ID!, $tags: [String!]!) { ${nombre}(id: $id, tags: $tags) { node { ... on Order { tags } } userErrors { message } } }`,
        { id: pedido.id, tags: lista },
      );
      const r = d[nombre];
      if (r?.userErrors?.length) throw new Error(`Shopify no aceptó el cambio: ${r.userErrors[0].message}`);
      if (r?.node?.tags) tags = r.node.tags;
      cambio = true;
    } catch (e) {
      if (!cambio) throw e;
      return { etiquetas: tags, error: e instanceof Error ? e.message : "Shopify no aceptó una parte del cambio." };
    }
  }
  return { etiquetas: tags, error: null };
}

// ── Manual ATC (24 nov 2026): anular el pedido y levantar la espera al confirmar.

/**
 * Anula el pedido en Shopify (como «Cancelar pedido» en el admin): sin avisar al cliente, sin reembolso (es contra entrega) y devolviendo el stock. Si el
 * pedido ya estaba anulado, no hace nada. El motivo va en la nota interna de la anulación y como etiqueta (la pone quien llama).
 */
export async function anularEnShopify(app: AppTienda, numero: string, motivo: string): Promise<void> {
  const token = await tokenConEscritura(app);
  const pedido = await buscarPedido(app, token, numero);
  const estado = await graphql<{ order: { cancelledAt: string | null } | null }>(app, token, "query($id: ID!) { order(id: $id) { cancelledAt } }", { id: pedido.id });
  if (estado.order?.cancelledAt) return;
  type Res = { orderCancel: { orderCancelUserErrors: { message: string }[] } | null };
  const variables = { id: pedido.id, nota: `Anulado desde el sistema: ${motivo}`.slice(0, 250) };
  // Shopify cambió cómo se dice «sin reembolso» (`refund` → `refundMethod`): se prueba una forma y, si no la reconoce, la otra.
  const formas = [
    `mutation($id: ID!, $nota: String) { orderCancel(orderId: $id, reason: CUSTOMER, refund: false, restock: true, notifyCustomer: false, staffNote: $nota) { orderCancelUserErrors { message } } }`,
    `mutation($id: ID!, $nota: String) { orderCancel(orderId: $id, reason: CUSTOMER, refundMethod: { originalPaymentMethodsRefund: false }, restock: true, notifyCustomer: false, staffNote: $nota) { orderCancelUserErrors { message } } }`,
  ];
  let ultimo: unknown = null;
  for (const forma of formas) {
    try {
      const d = await graphql<Res>(app, token, forma, variables);
      const errores = d.orderCancel?.orderCancelUserErrors ?? [];
      if (errores.length) throw new Error(`Shopify no anuló el pedido: ${errores[0].message}`);
      return;
    } catch (e) {
      ultimo = e;
      if (!(e instanceof Error) || !/refund/i.test(e.message) || /no anuló/.test(e.message)) throw e;
    }
  }
  throw ultimo instanceof Error ? ultimo : new Error("Shopify no anuló el pedido.");
}

/**
 * Levanta la espera del pedido (los envíos «En espera» pasan a «No preparado» y despacho ya los puede preparar). Necesita el permiso
 * `write_merchant_managed_fulfillment_orders`; sin él devuelve false y no hace nada (la espera se levanta en Shopify). Sin espera, true.
 */
export async function liberarEsperaEnShopify(app: AppTienda, numero: string, id?: string | null, pausaMs = 1_500): Promise<boolean> {
  // Antes, sin el permiso devolvía false y el aviso se perdía; ahora se vuelve a pedir el acceso (por si se aprobó después) y, si de verdad falta, el error lo dice (16 dic 2026).
  const token = await tokenCon(app, PERMISO_GUIA, "levantar la espera");
  // Con el id ya buscado en la misma acción, no se busca otra vez.
  const pedido = id ? { id } : await buscarPedido(app, token, numero);
  const envios = async () => {
    const d = await graphql<{ order: { fulfillmentOrders: { nodes: { id: string; status: string }[] } } | null }>(
      app,
      token,
      "query($id: ID!) { order(id: $id) { fulfillmentOrders(first: 10) { nodes { id status } } } }",
      { id: pedido.id },
    );
    return d.order?.fulfillmentOrders.nodes ?? [];
  };
  const enEspera = (await envios()).filter((x) => x.status === "ON_HOLD");
  for (const fo of enEspera) {
    const r = await graphql<{ fulfillmentOrderReleaseHold: { userErrors: { message: string }[] } | null }>(
      app,
      token,
      "mutation($id: ID!) { fulfillmentOrderReleaseHold(id: $id) { userErrors { message } } }",
      { id: fo.id },
    );
    const errores = r.fulfillmentOrderReleaseHold?.userErrors ?? [];
    if (errores.length) throw new Error(`Shopify no levantó la espera: ${errores[0].message}`);
  }
  if (!enEspera.length) return true;
  // Shopify puede tardar unos segundos en soltar la retención: se comprueba que de verdad quedó sin espera (16 dic 2026: antes se daba por hecho sin mirar).
  for (let intento = 0; intento < 3; intento++) {
    await new Promise((ok) => setTimeout(ok, pausaMs));
    if (!(await envios()).some((x) => x.status === "ON_HOLD")) return true;
  }
  throw new Error("Shopify sigue con el pedido «En espera»: si la espera la puso otra app o una persona, hay que levantarla en Shopify.");
}

// ── Manual ATC, el resto del recorrido (24 nov 2026): la guía de la asesora, el «Entregado» de la coordinadora y el «Pagado» de Finanzas.

/**
 * El token con un permiso de escritura dado; si falta, el error dice cuál aprobar y qué permisos tiene hoy la app (los nombres de los permisos no son
 * secretos: sirven para ver si la versión nueva quedó activa).
 */
export async function tokenCon(app: AppTienda, permiso: string, para: string): Promise<string> {
  let acceso = await accesoDeApp(app);
  const tiene = (scope: string) => scope.split(",").map((s) => s.trim()).includes(permiso);
  if (tiene(acceso.scope)) return acceso.token;
  olvidarAcceso(app);
  acceso = await accesoDeApp(app);
  if (tiene(acceso.scope)) return acceso.token;
  const hoy = acceso.scope.split(",").map((s) => s.trim()).filter((s) => s.startsWith("write_"));
  throw new Error(
    `Para ${para} falta aprobar en la app de Shopify de ${app.tienda} el permiso «${permiso}» (Dev Dashboard → nueva versión → aprobar en la tienda). Hoy la app tiene: ${hoy.join(", ") || "ningún permiso de escritura"}.`,
  );
}

/**
 * Cargar o cambiar la guía (`fulfillmentTrackingInfoUpdate`) pide el permiso de los envíos que prepara la tienda, no `write_fulfillments` (ese es para
 * los eventos del envío, como «Entregado»). Corregido el 24 nov 2026: Kenku y Oferfy tenían el bueno y el sistema pedía el otro.
 */
const PERMISO_GUIA = "write_merchant_managed_fulfillment_orders";

interface EnvioPedido {
  id: string;
  displayStatus: string | null;
  /** Las guías que ya tiene cargadas ese envío. */
  guias: string[];
}

/** Los envíos (fulfillments) del pedido que no se cancelaron, del más nuevo al más viejo; si tiene correo y si está anulado. */
async function enviosDelPedido(app: AppTienda, token: string, numero: string): Promise<{ envios: EnvioPedido[]; correo: boolean; anulado: boolean }> {
  const pedido = await buscarPedido(app, token, numero);
  const d = await graphql<{
    order: {
      email: string | null;
      cancelledAt: string | null;
      fulfillments: { id: string; status: string; displayStatus: string | null; createdAt: string; trackingInfo: { number: string | null }[] }[];
    } | null;
  }>(app, token, "query($id: ID!) { order(id: $id) { email cancelledAt fulfillments(first: 10) { id status displayStatus createdAt trackingInfo { number } } } }", { id: pedido.id });
  const envios = (d.order?.fulfillments ?? [])
    .filter((f) => f.status !== "CANCELLED" && f.status !== "ERROR")
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((f) => ({ id: f.id, displayStatus: f.displayStatus, guias: (f.trackingInfo ?? []).map((t) => String(t.number ?? "").trim()).filter(Boolean) }));
  return { envios, correo: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(d.order?.email ?? "").trim()), anulado: !!d.order?.cancelledAt };
}

/**
 * Los envíos del pedido tal como están en Shopify (solo lectura): empresa, guía, enlace y estado de cada uno. Para la ficha de Costa Rica, donde Drop carga la guía
 * y llega sola a Shopify (16 dic 2026). Usa el permiso de lectura de la app: no escribe nada.
 */
export async function leerEnviosShopify(app: AppTienda, numero: string): Promise<EnvioShopify[]> {
  const { token } = await accesoDeApp(app);
  const pedido = await buscarPedido(app, token, numero);
  const d = await graphql<{ order: { fulfillments: (Omit<EnvioShopify, "trackingInfo"> & { trackingInfo: EnvioShopify["trackingInfo"] })[] } | null }>(
    app,
    token,
    "query($id: ID!) { order(id: $id) { fulfillments(first: 10) { status displayStatus createdAt inTransitAt deliveredAt trackingInfo { company number url } } } }",
    { id: pedido.id },
  );
  return d.order?.fulfillments ?? [];
}

/** El envío (fulfillment) del pedido: el último que no se canceló. Sin envío, despacho todavía no lo preparó. */
async function envioDelPedido(app: AppTienda, token: string, numero: string): Promise<EnvioPedido & { correo: boolean }> {
  const { envios, correo } = await enviosDelPedido(app, token, numero);
  if (!envios.length) throw new Error("El pedido todavía no está preparado en Shopify: despacho lo prepara primero y después se carga la guía.");
  return { ...envios[0], correo };
}

export type CargaGuiaSola = { resultado: "cargada"; correo: boolean } | { resultado: "ya_tenia"; guia: string } | { resultado: "no_preparado" } | { resultado: "anulado" };

/**
 * La guía que llega de SISCORE (24 nov 2026, pedido de Hernán: «la guía trae el número de pedido, no hay forma de que el sistema se pierda»): la carga
 * solo si el pedido no tiene ninguna guía en Shopify, con el correo de seguimiento al cliente. Si ya tenía una (la cargó una asesora), no la pisa ni le
 * vuelve a escribir al cliente. Sin envío (no preparado) o anulado, no hace nada y lo dice. Lanza si falta el permiso o Shopify no la acepta.
 */
export async function cargarGuiaSiFalta(
  app: AppTienda,
  numero: string,
  guia: { numero: string; empresa: string; url: string },
  /** false: la guía de un pedido ya entregado entra sin correo de seguimiento (28 nov 2026). */
  avisar = true,
): Promise<CargaGuiaSola> {
  const token = await tokenCon(app, PERMISO_GUIA, "cargar la guía");
  const { envios, correo, anulado } = await enviosDelPedido(app, token, numero);
  if (anulado) return { resultado: "anulado" };
  const ya = envios.flatMap((e) => e.guias)[0];
  if (ya) return { resultado: "ya_tenia", guia: ya };
  if (!envios.length) return { resultado: "no_preparado" };
  const d = await graphql<{ fulfillmentTrackingInfoUpdate: { userErrors: { message: string }[] } | null }>(
    app,
    token,
    "mutation($id: ID!, $info: FulfillmentTrackingInput!, $avisar: Boolean!) { fulfillmentTrackingInfoUpdate(fulfillmentId: $id, trackingInfoInput: $info, notifyCustomer: $avisar) { userErrors { message } } }",
    { id: envios[0].id, info: { number: guia.numero, company: guia.empresa, url: guia.url }, avisar },
  );
  const errores = d.fulfillmentTrackingInfoUpdate?.userErrors ?? [];
  if (errores.length) throw new Error(`Shopify no aceptó la guía: ${errores[0].message}`);
  return { resultado: "cargada", correo };
}

/**
 * Carga la guía y el enlace público en el envío del pedido, con el correo de seguimiento al cliente (el manual lo pide activado). Dice si el pedido tiene
 * correo: sin correo, Shopify no tiene a quién mandarlo y el aviso va por WhatsApp.
 */
export async function cargarGuiaEnShopify(app: AppTienda, numero: string, guia: { numero: string; empresa: string; url: string }): Promise<{ correo: boolean }> {
  const token = await tokenCon(app, PERMISO_GUIA, "cargar la guía");
  const envio = await envioDelPedido(app, token, numero);
  const d = await graphql<{ fulfillmentTrackingInfoUpdate: { userErrors: { message: string }[] } | null }>(
    app,
    token,
    "mutation($id: ID!, $info: FulfillmentTrackingInput!) { fulfillmentTrackingInfoUpdate(fulfillmentId: $id, trackingInfoInput: $info, notifyCustomer: true) { userErrors { message } } }",
    { id: envio.id, info: { number: guia.numero, company: guia.empresa, url: guia.url } },
  );
  const errores = d.fulfillmentTrackingInfoUpdate?.userErrors ?? [];
  if (errores.length) throw new Error(`Shopify no aceptó la guía: ${errores[0].message}`);
  return { correo: envio.correo };
}

/** «Marcar como entregado» en Shopify (un evento DELIVERED en el envío). Si ya está entregado, no hace nada. */
export async function marcarEntregadoEnShopify(app: AppTienda, numero: string): Promise<void> {
  const token = await tokenCon(app, "write_fulfillments", "marcar el pedido como entregado");
  const envio = await envioDelPedido(app, token, numero);
  if (envio.displayStatus === "DELIVERED") return;
  const d = await graphql<{ fulfillmentEventCreate: { userErrors: { message: string }[] } | null }>(
    app,
    token,
    "mutation($ev: FulfillmentEventInput!) { fulfillmentEventCreate(fulfillmentEvent: $ev) { userErrors { message } } }",
    { ev: { fulfillmentId: envio.id, status: "DELIVERED", happenedAt: new Date().toISOString() } },
  );
  const errores = d.fulfillmentEventCreate?.userErrors ?? [];
  if (errores.length) throw new Error(`Shopify no lo marcó como entregado: ${errores[0].message}`);
}

/**
 * «Marcar preparado» (1 dic 2026): crea el envío (fulfillment) de lo que falta preparar, sin avisar al cliente. Con el pedido «En espera» no deja: primero
 * se confirma. Devuelve false si ya estaba preparado.
 */
export async function marcarPreparadoEnShopify(app: AppTienda, numero: string): Promise<boolean> {
  const token = await tokenCon(app, PERMISO_GUIA, "marcar el pedido como preparado");
  const pedido = await buscarPedido(app, token, numero);
  const d = await graphql<{ order: { cancelledAt: string | null; fulfillmentOrders: { nodes: { id: string; status: string }[] } } | null }>(
    app,
    token,
    "query($id: ID!) { order(id: $id) { cancelledAt fulfillmentOrders(first: 10) { nodes { id status } } } }",
    { id: pedido.id },
  );
  if (d.order?.cancelledAt) throw new Error("El pedido está anulado en Shopify.");
  const todos = d.order?.fulfillmentOrders.nodes ?? [];
  if (todos.some((f) => f.status === "ON_HOLD")) throw new Error("El pedido está «En espera» en Shopify: primero hay que confirmarlo.");
  const abiertos = todos.filter((f) => f.status === "OPEN" || f.status === "IN_PROGRESS");
  if (!abiertos.length) return false;
  const r = await graphql<{ fulfillmentCreate: { userErrors: { message: string }[] } | null }>(
    app,
    token,
    "mutation($f: FulfillmentInput!) { fulfillmentCreate(fulfillment: $f) { userErrors { message } } }",
    { f: { notifyCustomer: false, lineItemsByFulfillmentOrder: abiertos.map((f) => ({ fulfillmentOrderId: f.id })) } },
  );
  const errores = r.fulfillmentCreate?.userErrors ?? [];
  if (errores.length) throw new Error(`Shopify no lo marcó como preparado: ${errores[0].message}`);
  return true;
}

/** Quita el «Preparado»: cancela los envíos del pedido (vuelve a «No preparado»). No si ya se marcó entregado. Devuelve false si no estaba preparado. */
export async function quitarPreparadoEnShopify(app: AppTienda, numero: string): Promise<boolean> {
  const token = await tokenCon(app, PERMISO_GUIA, "quitar el «Preparado» del pedido");
  const { envios } = await enviosDelPedido(app, token, numero);
  if (!envios.length) return false;
  if (envios.some((e) => e.displayStatus === "DELIVERED")) throw new Error("El pedido está «Entregado» en Shopify: quita primero el «Entregado».");
  for (const e of envios) {
    const r = await graphql<{ fulfillmentCancel: { userErrors: { message: string }[] } | null }>(app, token, "mutation($id: ID!) { fulfillmentCancel(id: $id) { userErrors { message } } }", { id: e.id });
    const errores = r.fulfillmentCancel?.userErrors ?? [];
    if (errores.length) throw new Error(`Shopify no quitó el «Preparado»: ${errores[0].message}`);
  }
  return true;
}

/**
 * Quita el «Entregado» de un pedido: borra los eventos DELIVERED de sus envíos (1 dic 2026, entregas puestas por error). Solo la API REST de Shopify borra un evento. No toca el pago: «Pagado» no se puede
 * quitar. Devuelve false si no estaba marcado como entregado.
 */
const idDe = (gid: string) => String(gid).split("/").pop()!.split("?")[0];

export async function quitarEntregadoEnShopify(app: AppTienda, numero: string): Promise<boolean> {
  const token = await tokenCon(app, "write_fulfillments", "quitar el «Entregado» del pedido");
  const pedido = await buscarPedido(app, token, numero);
  const d = await graphql<{ order: { fulfillments: { id: string; status: string; events: { nodes: { id: string; status: string }[] } }[] } | null }>(
    app,
    token,
    "query($id: ID!) { order(id: $id) { fulfillments(first: 10) { id status events(first: 50) { nodes { id status } } } } }",
    { id: pedido.id },
  );
  let quitado = false;
  for (const f of d.order?.fulfillments ?? []) {
    if (f.status === "CANCELLED" || f.status === "ERROR") continue;
    for (const ev of f.events.nodes.filter((x) => x.status === "DELIVERED")) {
      const ruta = `https://${app.dominio}/admin/api/${VERSION_API}/orders/${idDe(pedido.id)}/fulfillments/${idDe(f.id)}/events/${idDe(ev.id)}.json`;
      const r = await fetch(ruta, { method: "DELETE", headers: { "X-Shopify-Access-Token": token, Accept: "application/json" }, signal: AbortSignal.timeout(20_000) });
      if (!r.ok) throw new Error(`Shopify no quitó el «Entregado» (HTTP ${r.status}).`);
      quitado = true;
    }
  }
  return quitado;
}

/** Pasa el pago de «Pendiente» a «Pagado» (Finanzas, con el dinero en el banco). Si ya está pagado, no hace nada. */
export async function marcarPagadoEnShopify(app: AppTienda, numero: string): Promise<void> {
  const token = await tokenConEscritura(app);
  const pedido = await buscarPedido(app, token, numero);
  const e = await graphql<{ order: { displayFinancialStatus: string | null; cancelledAt: string | null } | null }>(app, token, "query($id: ID!) { order(id: $id) { displayFinancialStatus cancelledAt } }", { id: pedido.id });
  if (e.order?.cancelledAt) throw new Error("El pedido está anulado en Shopify: no se marca como pagado.");
  if (e.order?.displayFinancialStatus === "PAID") return;
  const d = await graphql<{ orderMarkAsPaid: { userErrors: { message: string }[] } | null }>(
    app,
    token,
    "mutation($id: ID!) { orderMarkAsPaid(input: { id: $id }) { userErrors { message } } }",
    { id: pedido.id },
  );
  const errores = d.orderMarkAsPaid?.userErrors ?? [];
  if (errores.length) throw new Error(`Shopify no lo marcó como pagado: ${errores[0].message}`);
}

// ── Avisos de atención al cliente (26 nov 2026): cambiar la dirección del pedido y dejar «En espera» los pedidos nuevos.

/**
 * Cambia la dirección de envío del pedido: «Dirección exacta» (`address1`) y «Corregimiento» (`city`, que es de donde el sistema lo lee; `address2` queda vacía porque la referencia ya va en la dirección exacta). El bot todavía no entiende las direcciones
 * enredadas que escribe el cliente y la asesora la arregla al confirmar. `orderUpdate` reemplaza la dirección entera, así que se leen los demás datos
 * (nombre, teléfono, ciudad, provincia, país) y se mandan igual. Pide `write_orders`. Lanza el error en palabras; si lanza, no cambió nada.
 */
export async function cambiarDireccionEnShopify(app: AppTienda, numero: string, cambio: { direccion: string; corregimiento: string }): Promise<void> {
  const token = await tokenConEscritura(app);
  const pedido = await buscarPedido(app, token, numero);
  const d = await graphql<{
    order: {
      cancelledAt: string | null;
      shippingAddress: Record<"firstName" | "lastName" | "company" | "city" | "provinceCode" | "zip" | "phone" | "countryCodeV2", string | null> | null;
    } | null;
  }>(app, token, "query($id: ID!) { order(id: $id) { cancelledAt shippingAddress { firstName lastName company city provinceCode zip phone countryCodeV2 } } }", { id: pedido.id });
  if (d.order?.cancelledAt) throw new Error("El pedido está anulado en Shopify: no se cambia la dirección.");
  const a = d.order?.shippingAddress;
  if (!a) throw new Error("El pedido no tiene dirección de envío en Shopify (por ejemplo, retiro en tienda): no hay dirección que cambiar.");
  const ciudad = cambio.corregimiento || a.city;
  const entrada: Record<string, string | null> = {
    firstName: a.firstName,
    lastName: a.lastName,
    company: a.company,
    address1: cambio.direccion,
    address2: "",
    city: ciudad,
    provinceCode: a.provinceCode,
    zip: a.zip,
    phone: a.phone,
    countryCode: a.countryCodeV2,
  };
  const limpia = Object.fromEntries(Object.entries(entrada).filter(([k, v]) => v !== null || k === "address2"));

  const enviar = async (direccion: Record<string, unknown>) => {
    const r = await graphql<{ orderUpdate: { userErrors: { field?: string[] | null; message: string }[] } | null }>(
      app,
      token,
      "mutation($input: OrderInput!) { orderUpdate(input: $input) { userErrors { field message } } }",
      { input: { id: pedido.id, shippingAddress: direccion } },
    );
    return r.orderUpdate?.userErrors ?? [];
  };

  let errores = await enviar(limpia);
  if (errores.length) {
    // Algunos pedidos de Panamá o bots traen `provinceCode`, `zip` o `phone` que `orderUpdate` rechaza al reenviar la dirección entera.
    // Reintentamos quitando los campos auxiliares reportados (o todos los opcionales) para no bloquear el cambio de calle/corregimiento.
    const camposError = new Set(errores.flatMap((e) => e.field ?? []).filter((f) => f !== "shippingAddress" && f !== "address1" && f !== "address2" && f !== "city"));
    const sinConflictivos = Object.fromEntries(
      Object.entries(limpia).filter(([k]) => (camposError.size ? !camposError.has(k) : !["provinceCode", "zip", "phone", "company"].includes(k))),
    );
    if (Object.keys(sinConflictivos).length < Object.keys(limpia).length) {
      errores = await enviar(sinConflictivos);
    }
    if (errores.length) {
      const minima = Object.fromEntries(
        Object.entries(limpia).filter(([k]) => ["firstName", "lastName", "address1", "address2", "city", "countryCode"].includes(k)),
      );
      if (Object.keys(minima).length < Object.keys(sinConflictivos).length) {
        errores = await enviar(minima);
      }
    }
  }
  if (errores.length) {
    // Respaldo por REST: actualiza solo la dirección (address1, address2 y city) sin tocar ni revalidar country_code / province_code (útil cuando el pedido vino sin país o con región que GraphQL rechaza).
    const numId = idDe(pedido.id);
    const res = await fetch(`https://${app.dominio}/admin/api/${VERSION_API}/orders/${numId}.json`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", "X-Shopify-Access-Token": token, Accept: "application/json" },
      body: JSON.stringify({
        order: {
          id: Number(numId) || numId,
          shipping_address: { address1: cambio.direccion, address2: "", ...(ciudad ? { city: ciudad } : {}) },
        },
      }),
      signal: AbortSignal.timeout(20_000),
    });
    if (res.ok) return;
    const cuerpo = (await res.json().catch(() => ({}))) as { errors?: unknown };
    // Qué respondió Shopify de verdad (2 dic 2026): antes, si `errors` no era un texto, se mostraba el error de GraphQL y se perdía el del respaldo REST, que es el que explica por qué no se pudo.
    const rest = typeof cuerpo.errors === "string" ? cuerpo.errors : cuerpo.errors ? JSON.stringify(cuerpo.errors).slice(0, 300) : "sin detalle";
    const campos = [...new Set(errores.flatMap((e) => e.field ?? []))].join(", ");
    throw new DireccionRechazada(`Shopify no cambió la dirección: ${errores[0].message}${campos ? ` (campo: ${campos})` : ""}. Respaldo REST ${res.status}: ${rest}`);
  }
}

/**
 * Cambia el teléfono de un pedido en Shopify (17 dic 2026, pedido de Jhokser: el cliente escribió desde otro número y el del pedido estaba mal). Cambia el de la dirección de envío,
 * que es el que lee el sistema (`telefono: dir.phone ?? o.phone`, `finanzas/shopify.ts`) y el que ve despacho, y, aparte, el del pedido. Sin la del envío, la próxima lectura de Shopify
 * volvería a poner el viejo en el sistema, así que si esa no se puede cambiar (GraphQL y el respaldo REST), lanza el error y no se cambia nada más. `telefono` va en formato +507…
 */
export async function cambiarTelefonoEnShopify(app: AppTienda, numero: string, telefono: string): Promise<void> {
  if (!/^\+\d{8,15}$/.test(telefono)) throw new Error("El teléfono nuevo no tiene un formato válido.");
  const token = await tokenConEscritura(app);
  const pedido = await buscarPedido(app, token, numero);
  const d = await graphql<{
    order: {
      cancelledAt: string | null;
      shippingAddress: Record<"firstName" | "lastName" | "company" | "address1" | "address2" | "city" | "provinceCode" | "zip" | "countryCodeV2", string | null> | null;
    } | null;
  }>(
    app,
    token,
    "query($id: ID!) { order(id: $id) { cancelledAt shippingAddress { firstName lastName company address1 address2 city provinceCode zip countryCodeV2 } } }",
    { id: pedido.id },
  );
  if (d.order?.cancelledAt) throw new Error("El pedido está anulado en Shopify: no se cambia el teléfono.");
  const actualizar = async (input: Record<string, unknown>) => {
    const r = await graphql<{ orderUpdate: { userErrors: { field?: string[] | null; message: string }[] } | null }>(
      app,
      token,
      "mutation($input: OrderInput!) { orderUpdate(input: $input) { userErrors { field message } } }",
      { input: { id: pedido.id, ...input } },
    );
    return r.orderUpdate?.userErrors ?? [];
  };
  const a = d.order?.shippingAddress;
  if (a) {
    const direccion = Object.fromEntries(
      Object.entries({ firstName: a.firstName, lastName: a.lastName, company: a.company, address1: a.address1, address2: a.address2 ?? "", city: a.city, provinceCode: a.provinceCode, zip: a.zip, countryCode: a.countryCodeV2 }).filter(
        ([, v]) => v !== null,
      ),
    );
    const errores = await actualizar({ shippingAddress: { ...direccion, phone: telefono } });
    if (errores.length) {
      // Respaldo por REST: solo el teléfono de la dirección, sin revalidar país ni provincia (como el de la dirección).
      const numId = idDe(pedido.id);
      const res = await fetch(`https://${app.dominio}/admin/api/${VERSION_API}/orders/${numId}.json`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", "X-Shopify-Access-Token": token, Accept: "application/json" },
        body: JSON.stringify({ order: { id: Number(numId) || numId, shipping_address: { phone: telefono } } }),
        signal: AbortSignal.timeout(20_000),
      });
      if (!res.ok) {
        const cuerpo = (await res.json().catch(() => ({}))) as { errors?: unknown };
        const rest = typeof cuerpo.errors === "string" ? cuerpo.errors : cuerpo.errors ? JSON.stringify(cuerpo.errors).slice(0, 300) : "sin detalle";
        throw new Error(`Shopify no cambió el teléfono de la dirección: ${errores[0].message}. Respaldo REST ${res.status}: ${rest}`);
      }
    }
  }
  // El teléfono del propio pedido: con dirección es un complemento (si Shopify no lo acepta no se frena); sin dirección de envío (retiro en tienda) es lo único que hay.
  const erroresPedido = await actualizar({ phone: telefono }).catch((e: unknown) => [{ message: e instanceof Error ? e.message : "Shopify no respondió." }]);
  if (erroresPedido.length && !a) throw new Error(`Shopify no cambió el teléfono del pedido: ${erroresPedido[0].message}.`);
}

/**
 * Shopify revisó la dirección y la rechazó (Kenku: «Country/region not supported», 2 dic 2026). Es distinto de no tener permiso o de un pedido anulado: solo
 * con este error el sistema usa el plan B y escribe la dirección en la nota del pedido.
 */
export class DireccionRechazada extends Error {
  constructor(mensaje: string) {
    super(mensaje);
    this.name = "DireccionRechazada";
  }
}

/**
 * Plan B de la dirección: escribe «Cambio direccion, …» en la nota del pedido de Shopify. Lee la nota de hoy (otra persona pudo cambiarla), conserva lo que
 * tenga y reemplaza solo la línea de un cambio anterior (`notaConCambioDeDireccion`). Vuelve a leer para comprobar que quedó. Devuelve la nota nueva; lanza
 * el error en palabras si no se pudo (y entonces no cambió nada).
 */
export async function ponerDireccionEnNotaShopify(app: AppTienda, numero: string, linea: string): Promise<string> {
  const token = await tokenConEscritura(app);
  const pedido = await buscarPedido(app, token, numero);
  const d = await graphql<{ order: { note: string | null; cancelledAt: string | null } | null }>(app, token, "query($id: ID!) { order(id: $id) { note cancelledAt } }", { id: pedido.id });
  if (d.order?.cancelledAt) throw new Error("El pedido está anulado en Shopify: no se cambia la dirección.");
  const nota = notaConCambioDeDireccion(d.order?.note, linea);
  const r = await graphql<{ orderUpdate: { order: { note: string | null } | null; userErrors: { message: string }[] } | null }>(
    app,
    token,
    "mutation($input: OrderInput!) { orderUpdate(input: $input) { order { note } userErrors { message } } }",
    { input: { id: pedido.id, note: nota } },
  );
  const errores = r.orderUpdate?.userErrors ?? [];
  if (errores.length) throw new Error(`Shopify no dejó la dirección en la nota: ${errores[0].message}`);
  if ((r.orderUpdate?.order?.note ?? "").trim() !== nota.trim()) throw new Error("Shopify no dejó la nota como se pidió.");
  return nota;
}

/** La nota de Shopify cambió mientras la persona la editaba: trae la que hay hoy (14 dic 2026). */
export class NotaCambiada extends Error {
  constructor(readonly actual: string) {
    super("La nota cambió en Shopify mientras la editabas.");
    this.name = "NotaCambiada";
  }
}

/** La nota del pedido tal como está hoy en Shopify (no la copia de 500 caracteres del sistema). */
export async function leerNotaEnShopify(app: AppTienda, numero: string): Promise<string> {
  const token = await tokenConEscritura(app);
  const pedido = await buscarPedido(app, token, numero);
  const d = await graphql<{ order: { note: string | null } | null }>(app, token, "query($id: ID!) { order(id: $id) { note } }", { id: pedido.id });
  if (!d.order) throw new Error("Shopify no encontró el pedido.");
  return d.order.note ?? "";
}

/**
 * Cambia la nota del pedido en Shopify (14 dic 2026, pedido de Jhokser). Funciona también en un pedido entregado o cancelado: corregir una nota no mueve nada.
 * `vista` es la nota que la persona vio al abrir el editor: si hoy es otra (alguien la cambió en Shopify), lanza `NotaCambiada` y no escribe; con `null` se
 * escribe sin comprobarlo. Vuelve a leer para confirmar que quedó. Devuelve la nota de antes y si cambió algo (la misma nota no escribe nada).
 */
export async function cambiarNotaEnShopify(app: AppTienda, numero: string, nota: string, vista: string | null): Promise<{ antes: string; cambio: boolean }> {
  const token = await tokenConEscritura(app);
  const pedido = await buscarPedido(app, token, numero);
  const d = await graphql<{ order: { note: string | null } | null }>(app, token, "query($id: ID!) { order(id: $id) { note } }", { id: pedido.id });
  if (!d.order) throw new Error("Shopify no encontró el pedido.");
  const antes = d.order.note ?? "";
  if (vista !== null && !mismaNota(antes, vista)) throw new NotaCambiada(antes);
  if (mismaNota(antes, nota)) return { antes, cambio: false };
  const r = await graphql<{ orderUpdate: { order: { note: string | null } | null; userErrors: { message: string }[] } | null }>(
    app,
    token,
    "mutation($input: OrderInput!) { orderUpdate(input: $input) { order { note } userErrors { message } } }",
    { input: { id: pedido.id, note: nota } },
  );
  const errores = r.orderUpdate?.userErrors ?? [];
  if (errores.length) throw new Error(`Shopify no cambió la nota: ${errores[0].message}`);
  if (!mismaNota(r.orderUpdate?.order?.note, nota)) throw new Error("Shopify no dejó la nota como se pidió.");
  return { antes, cambio: true };
}

/**
 * Deja «En espera» los envíos abiertos del pedido (manual ATC: despacho no lo prepara hasta que la asesora confirma los datos; al confirmar desde el
 * sistema se levanta con `liberarEsperaEnShopify`). Pide el permiso de los envíos de la tienda. Devuelve cuántos envíos quedaron en espera (0 si ya
 * lo estaban o si el pedido ya salió).
 */
export async function ponerEnEsperaEnShopify(app: AppTienda, numero: string, id?: string | null, pausaMs = 3_000): Promise<number> {
  return (await retenerEnvios(app, numero, "Por confirmar datos: la asesora lo confirma desde el sistema.", id, pausaMs)).puestas;
}

/**
 * «En espera» por un pago por adelantado sin acreditar (27 dic 2026, pedido de María José): Despacho no lo ve para imprimir hasta que Conciliación confirma el dinero. Falla si el
 * pedido no quedó en espera (ya preparado): no se puede dar por retenido uno que ya salió. Devuelve cuántos envíos puso (0 si ya estaba en espera).
 */
export async function retenerPorPagoEnShopify(app: AppTienda, numero: string, id?: string | null): Promise<number> {
  const r = await retenerEnvios(app, numero, "Pagado por adelantado: espera a que Conciliación confirme el dinero en el banco.", id, 1_500);
  if (!r.puestas && !r.yaEstaban) throw new Error("En Shopify el pedido ya no tiene nada por preparar: no puede quedar en espera.");
  return r.puestas;
}

async function retenerEnvios(app: AppTienda, numero: string, nota: string, id: string | null | undefined, pausaMs: number): Promise<{ puestas: number; yaEstaban: number }> {
  const token = await tokenCon(app, PERMISO_GUIA, "dejar los pedidos en espera");
  const pedido = await elPedido(app, token, numero, id);
  let envios: { id: string; status: string }[] = [];
  for (let intento = 0; ; intento++) {
    const d = await graphql<{ order: { fulfillmentOrders: { nodes: { id: string; status: string }[] } } | null }>(
      app,
      token,
      "query($id: ID!) { order(id: $id) { fulfillmentOrders(first: 10) { nodes { id status } } } }",
      { id: pedido.id },
    );
    envios = d.order?.fulfillmentOrders.nodes ?? [];
    // Shopify crea los envíos unos segundos después del pedido: en uno recién llegado se vuelve a mirar.
    if (envios.length || !id || intento >= 4) break;
    await new Promise((ok) => setTimeout(ok, pausaMs));
  }
  let puestas = 0;
  for (const fo of envios.filter((x) => x.status === "OPEN")) {
    const r = await graphql<{ fulfillmentOrderHold: { userErrors: { message: string }[] } | null }>(
      app,
      token,
      "mutation($id: ID!, $hold: FulfillmentOrderHoldInput!) { fulfillmentOrderHold(id: $id, fulfillmentHold: $hold) { userErrors { message } } }",
      { id: fo.id, hold: { reason: "OTHER", reasonNotes: nota } },
    );
    const errores = r.fulfillmentOrderHold?.userErrors ?? [];
    if (errores.length) throw new Error(`Shopify no dejó el pedido en espera: ${errores[0].message}`);
    puestas++;
  }
  return { puestas, yaEstaban: envios.filter((x) => x.status === "ON_HOLD").length };
}
