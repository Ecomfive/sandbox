// Los comprobantes del pedido en Shopify (11 dic 2026): el archivo sube a los archivos de la tienda y queda enlazado en el campo «Comprobantes» del
// pedido, que se ve en la página del pedido del admin. Necesita en la app `write_files` y `write_orders`. Solo servidor.

import { CLAVE, MAX_COMPROBANTES, NAMESPACE, leerLista, type ArchivoComprobante } from "./comprobantes-pedido";
import { buscarPedido, graphql, tokenCon } from "./escribir-shopify";
import { accesoDeApp, olvidarAcceso, type AppTienda } from "./shopify-app";

export const PERMISO_ARCHIVOS = "write_files";
const TIPO = "list.file_reference";
const campo = { namespace: NAMESPACE, key: CLAVE };

export interface ComprobanteShopify {
  id: string;
  nombre: string | null;
  creado: string | null;
  /** El archivo (en la red de Shopify). Null mientras Shopify lo procesa. */
  url: string | null;
  miniatura: string | null;
  esImagen: boolean;
}

/** ¿La app de la tienda tiene el permiso de archivos? Con uno guardado sin él, pide otro token (pudo aprobarse después). */
export async function puedeSubirArchivos(app: AppTienda): Promise<boolean> {
  const tiene = (scope: string) => scope.split(",").map((s) => s.trim()).includes(PERMISO_ARCHIVOS);
  if (tiene((await accesoDeApp(app)).scope)) return true;
  olvidarAcceso(app);
  return tiene((await accesoDeApp(app)).scope);
}

async function tokenDeComprobantes(app: AppTienda): Promise<string> {
  await tokenCon(app, "write_orders", "dejar el comprobante en el pedido");
  return tokenCon(app, PERMISO_ARCHIVOS, "subir comprobantes");
}

type Nodo = {
  id: string;
  alt: string | null;
  createdAt: string | null;
  url?: string | null;
  image?: { url: string } | null;
  preview?: { image: { url: string } | null } | null;
};

export async function listarEnShopify(app: AppTienda, numero: string): Promise<ComprobanteShopify[]> {
  const token = await tokenDeComprobantes(app);
  const { id } = await buscarPedido(app, token, numero);
  const d = await graphql<{ order: { metafield: { references: { nodes: Nodo[] } | null } | null } | null }>(
    app,
    token,
    `query($id: ID!, $namespace: String!, $key: String!) { order(id: $id) { metafield(namespace: $namespace, key: $key) { references(first: ${MAX_COMPROBANTES}) { nodes {
      ... on MediaImage { id alt createdAt image { url } preview { image { url } } }
      ... on GenericFile { id alt createdAt url preview { image { url } } }
    } } } } }`,
    { id, ...campo },
  );
  return (d.order?.metafield?.references?.nodes ?? [])
    .filter((n) => n.id)
    .map((n) => {
      const esImagen = n.id.includes("/MediaImage/");
      return {
        id: n.id,
        nombre: n.alt,
        creado: n.createdAt,
        url: (esImagen ? n.image?.url : n.url) ?? null,
        miniatura: n.preview?.image?.url ?? n.image?.url ?? null,
        esImagen,
      };
    });
}

/** El campo «Comprobantes» de los pedidos, fijado para que se vea en la página del pedido. Se crea una vez por tienda. */
const conCampo = new Set<string>();

async function crearCampoSiFalta(app: AppTienda, token: string): Promise<void> {
  if (conCampo.has(app.dominio)) return;
  const hay = await graphql<{ metafieldDefinitions: { nodes: { id: string }[] } }>(
    app,
    token,
    "query($namespace: String!, $key: String!) { metafieldDefinitions(ownerType: ORDER, namespace: $namespace, key: $key, first: 1) { nodes { id } } }",
    campo,
  );
  if (!hay.metafieldDefinitions.nodes.length) {
    const crear = (pin: boolean) =>
      graphql<{ metafieldDefinitionCreate: { userErrors: { code: string | null; message: string }[] } }>(
        app,
        token,
        "mutation($d: MetafieldDefinitionInput!) { metafieldDefinitionCreate(definition: $d) { userErrors { code message } } }",
        { d: { ...campo, name: "Comprobantes", description: "Comprobantes subidos desde el sistema Ecomfive", ownerType: "ORDER", type: TIPO, pin } },
      );
    let errores = (await crear(true)).metafieldDefinitionCreate.userErrors;
    // Una tienda admite pocos campos fijados: sin sitio, queda sin fijar (se ve en «Mostrar todos»).
    if (errores.some((e) => /PIN/i.test(e.code ?? ""))) errores = (await crear(false)).metafieldDefinitionCreate.userErrors;
    const otro = errores.find((e) => e.code !== "TAKEN");
    if (otro) throw new Error(`Shopify no creó el campo «Comprobantes»: ${otro.message}`);
  }
  conCampo.add(app.dominio);
}

const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Sube el archivo a los archivos de la tienda y devuelve su identificador, cuando Shopify ya lo procesó. */
async function crearArchivo(app: AppTienda, token: string, archivo: ArchivoComprobante, bytes: Uint8Array, nombre: string, alt: string): Promise<string> {
  const recurso = archivo.esImagen ? "IMAGE" : "FILE";
  const s = await graphql<{ stagedUploadsCreate: { stagedTargets: { url: string; resourceUrl: string; parameters: { name: string; value: string }[] }[]; userErrors: { message: string }[] } }>(
    app,
    token,
    "mutation($input: [StagedUploadInput!]!) { stagedUploadsCreate(input: $input) { stagedTargets { url resourceUrl parameters { name value } } userErrors { message } } }",
    { input: [{ resource: recurso, filename: nombre, mimeType: archivo.mime, httpMethod: "POST", fileSize: String(bytes.length) }] },
  );
  const destino = s.stagedUploadsCreate.stagedTargets[0];
  if (!destino?.url.startsWith("https://")) throw new Error(`Shopify no preparó la subida${s.stagedUploadsCreate.userErrors[0] ? `: ${s.stagedUploadsCreate.userErrors[0].message}` : "."}`);
  const form = new FormData();
  for (const p of destino.parameters) form.append(p.name, p.value);
  form.append("file", new Blob([new Uint8Array(bytes)], { type: archivo.mime }), nombre);
  const r = await fetch(destino.url, { method: "POST", body: form, signal: AbortSignal.timeout(30_000) });
  if (!r.ok) throw new Error(`Shopify no recibió el archivo (HTTP ${r.status}).`);
  const c = await graphql<{ fileCreate: { files: { id: string; fileStatus: string }[]; userErrors: { message: string }[] } }>(
    app,
    token,
    "mutation($files: [FileCreateInput!]!) { fileCreate(files: $files) { files { id fileStatus } userErrors { message } } }",
    { files: [{ originalSource: destino.resourceUrl, contentType: recurso, alt }] },
  );
  const creado = c.fileCreate.files[0];
  if (!creado) throw new Error(`Shopify no guardó el archivo: ${c.fileCreate.userErrors[0]?.message ?? "sin detalle"}.`);
  // Shopify lo procesa aparte: se espera un momento para no enlazar uno que va a fallar.
  let estado = creado.fileStatus;
  for (let i = 0; i < 12 && estado !== "READY" && estado !== "FAILED"; i++) {
    await esperar(1000);
    const n = await graphql<{ node: { fileStatus?: string } | null }>(app, token, "query($id: ID!) { node(id: $id) { ... on File { fileStatus } } }", { id: creado.id });
    estado = n.node?.fileStatus ?? estado;
  }
  if (estado === "FAILED") {
    await borrarArchivo(app, token, creado.id).catch(() => null);
    throw new Error("Shopify no pudo procesar el archivo. Prueba con otra foto o PDF.");
  }
  return creado.id;
}

async function borrarArchivo(app: AppTienda, token: string, id: string): Promise<void> {
  const d = await graphql<{ fileDelete: { userErrors: { message: string }[] } }>(app, token, "mutation($ids: [ID!]!) { fileDelete(fileIds: $ids) { userErrors { message } } }", { ids: [id] });
  if (d.fileDelete.userErrors[0]) throw new Error(`Shopify no borró el archivo: ${d.fileDelete.userErrors[0].message}`);
}

/**
 * Cambia la lista del pedido sin pisar lo que otra persona suba a la vez: Shopify solo guarda si el campo sigue como se leyó (`compareDigest`); si cambió,
 * se vuelve a leer y se intenta otra vez.
 */
async function cambiarLista(app: AppTienda, token: string, pedidoId: string, cambiar: (ids: string[]) => string[]): Promise<void> {
  let ultimo = "sin detalle";
  for (let i = 0; i < 3; i++) {
    const d = await graphql<{ order: { metafield: { value: string; compareDigest: string } | null } | null }>(
      app,
      token,
      "query($id: ID!, $namespace: String!, $key: String!) { order(id: $id) { metafield(namespace: $namespace, key: $key) { value compareDigest } } }",
      { id: pedidoId, ...campo },
    );
    const actual = d.order?.metafield ?? null;
    const ids = cambiar(leerLista(actual?.value));
    let errores: { code?: string | null; message: string }[];
    if (!ids.length) {
      errores = (
        await graphql<{ metafieldsDelete: { userErrors: { message: string }[] } }>(app, token, "mutation($m: [MetafieldIdentifierInput!]!) { metafieldsDelete(metafields: $m) { userErrors { message } } }", {
          m: [{ ownerId: pedidoId, ...campo }],
        })
      ).metafieldsDelete.userErrors;
    } else {
      errores = (
        await graphql<{ metafieldsSet: { userErrors: { code: string | null; message: string }[] } }>(app, token, "mutation($m: [MetafieldsSetInput!]!) { metafieldsSet(metafields: $m) { userErrors { code message } } }", {
          m: [{ ownerId: pedidoId, ...campo, type: TIPO, value: JSON.stringify(ids), compareDigest: actual?.compareDigest ?? null }],
        })
      ).metafieldsSet.userErrors;
    }
    if (!errores.length) return;
    ultimo = errores[0].message;
    if (errores[0].code !== "STALE_OBJECT") break;
  }
  throw new Error(`Shopify no guardó el comprobante en el pedido: ${ultimo}`);
}

export async function subirAShopify(app: AppTienda, numero: string, archivo: ArchivoComprobante, bytes: Uint8Array, nombre: string, alt: string): Promise<void> {
  const token = await tokenDeComprobantes(app);
  const { id: pedidoId } = await buscarPedido(app, token, numero);
  await crearCampoSiFalta(app, token);
  const archivoId = await crearArchivo(app, token, archivo, bytes, nombre, alt);
  try {
    await cambiarLista(app, token, pedidoId, (ids) => {
      if (ids.length >= MAX_COMPROBANTES) throw new Error(`Un pedido admite hasta ${MAX_COMPROBANTES} comprobantes.`);
      return [...ids, archivoId];
    });
  } catch (e) {
    // Sin enlazar al pedido el archivo no sirve: no se deja suelto en la tienda.
    await borrarArchivo(app, token, archivoId).catch(() => null);
    throw e;
  }
}

/** Lo quita del pedido y lo borra de los archivos de la tienda. Solo si de verdad es un comprobante de ese pedido. */
export async function quitarDeShopify(app: AppTienda, numero: string, archivoId: string): Promise<void> {
  const token = await tokenDeComprobantes(app);
  const { id: pedidoId } = await buscarPedido(app, token, numero);
  await cambiarLista(app, token, pedidoId, (ids) => {
    if (!ids.includes(archivoId)) throw new Error("Ese comprobante ya no está en el pedido.");
    return ids.filter((x) => x !== archivoId);
  });
  await borrarArchivo(app, token, archivoId);
}
