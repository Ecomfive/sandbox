import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  CUENTAS,
  LECTORES,
  LECTORES_PAIS,
  MAX_DIAS_LECTURA,
  VERSION_LECTOR,
  PARTES,
  AUTO_DROPI,
  archivoSubido,
  cargaDeUnaCorrida,
  diasPrimeraLectura,
  lectoresDe,
  nombreSitio,
  puedeActualizarDropi,
  paisesDropiDe,
  paisDeSitio,
  sesionCatalogoMx,
  sesionValida,
  sinExtension,
  tocaAutomatica,
  sitioDe,
} from "./partes";

const ext = (f: string) => readFileSync(`extension/ecomfive-dropi/${f}`, "utf8");

test("los lectores de la extensión son copias exactas de los que usan las tareas programadas", () => {
  assert.equal(ext("lectores/dropi-diario.js"), readFileSync("scripts/dropi-diario-navegador.js", "utf8"));
  assert.equal(ext("lectores/ventas-dropi.js"), readFileSync("scripts/ventas-dropi-navegador.js", "utf8"));
});

test("la extensión conoce los mismos lectores que el panel (archivo, función, avance y archivos que sube)", () => {
  const fondo = ext("fondo.js");
  for (const [clave, l] of Object.entries(LECTORES)) {
    // Effi no pasa por la extensión: el servidor lo lee por su API.
    if (sinExtension(clave as keyof typeof LECTORES)) continue;
    // En la extensión, «pais» es la pestaña donde corre: la de Dropi del país o la de Drop.
    assert.ok(fondo.includes(`${clave}: { pais: "${sitioDe(clave as keyof typeof LECTORES)}", archivo: "${l.archivo}", funcion: "${l.funcion}", estado: "${l.estado}", archivos: ${JSON.stringify(l.archivos).replace(/,/g, ", ")}`), clave);
    assert.ok(ext(l.archivo).includes(`async function ${l.funcion}(`), l.archivo);
  }
});

test("la extensión solo sube a la carpeta temporal del sistema en SU proyecto de Supabase", () => {
  const fuente = /const SUBIDA = \/(.+)\/;/.exec(ext("fondo.js"))![1];
  const subida = new RegExp(fuente);
  const id = "01a17000-1234-7abc-8def-0123456789ab";
  const sistema = "https://bcpndbpxbcfruivgizjn.supabase.co";
  assert.ok(subida.test(`${sistema}/storage/v1/object/upload/sign/wms-compras/tmp-dropi-panel/${id}/pedidos.json?token=xyz`));
  // Otro proyecto de Supabase con la misma carpeta ya no pasa (auditoría 27 oct 2026).
  assert.ok(!subida.test(`https://abcdefgh.supabase.co/storage/v1/object/upload/sign/wms-compras/tmp-dropi-panel/${id}/pedidos.json?token=xyz`));
  assert.ok(!subida.test(`${sistema}/storage/v1/object/upload/sign/otro-bucket/tmp-dropi-panel/${id}/pedidos.json?token=xyz`));
  assert.ok(!subida.test(`https://evil.example.com/storage/v1/object/upload/sign/wms-compras/tmp-dropi-panel/${id}/pedidos.json?token=xyz`));
  assert.ok(!subida.test(`${sistema}/storage/v1/object/upload/sign/wms-compras/tmp-dropi-panel/../x/pedidos.json?token=xyz`));
});

test("el puente solo va en las páginas del sistema y la extensión solo entra a Dropi", () => {
  const m = JSON.parse(ext("manifest.json")) as { host_permissions: string[]; content_scripts: { matches: string[] }[]; permissions: string[] };
  assert.deepEqual(m.host_permissions, ["https://app.dropi.pa/*", "https://app.dropi.cr/*", "https://app.dropi.mx/*", "https://mx.droplatam.com.br/*", "https://app.tuwinner.com/*", "https://app.soydrop.com/*", "https://dunamixfy.cr/*", "https://servientrega-clientes.appsiscore.com/*", "https://wynexpress.com/*", "https://www.moovin.me/*", "https://tracking.puertaapuertacr.com/*", "https://my.zadarma.com/*", "https://www.facebook.com/*", "https://www.tiktok.com/*"]);
  // «Buscar 10 videos» (0.16.0, 24 dic 2026, Hernán): en Meta y TikTok solo se leen los videos de una búsqueda. Solo abre la Biblioteca de anuncios, la
  // búsqueda y los hashtags; no pulsa, no escribe, no llama a nada y no toca la sesión de la persona.
  const videos = ext("lectores/videos.js").replace(/^\s*\/\/.*$/gm, "");
  for (const prohibida of ["fetch(", "XMLHttpRequest", "sendBeacon", "localStorage", "sessionStorage", "indexedDB", "document.cookie", ".click(", ".submit(", "dispatchEvent", ".value ="]) assert.ok(!videos.includes(prohibida), `videos: ${prohibida}`);
  const sitios = ext("fondo.js").match(/const SITIO_VIDEOS = \{[\s\S]*?\n\};/)?.[0] ?? "";
  assert.deepEqual([...sitios.matchAll(/https:\/\/[^?$`]+/g)].map((x) => x[0]), ["https://www.facebook.com/ads/library/", "https://www.tiktok.com/search/video", "https://www.tiktok.com/tag/"]);
  // Zadarma (0.14.0, 19 dic 2026, Hernán): solo marca en el teléfono web de quien pulsa «Llamar» (número de 8 a 15 dígitos); no lee
  // nada de Zadarma (ni el registro de llamadas ni la cuenta) y solo entra a /connect.
  const fondo = ext("fondo.js");
  const zadarma = fondo.slice(fondo.indexOf("// ── Teléfono web de Zadarma"), fondo.indexOf("async function atender("));
  assert.ok(zadarma.includes("^\\d{8,15}$") && zadarma.includes("/connect"), "Zadarma: número validado y solo el teléfono web");
  for (const prohibida of ["fetch(", "innerText", "textContent", "localStorage", "document.cookie", "chrome.storage"]) assert.ok(!zadarma.includes(prohibida), `Zadarma: ${prohibida}`);
  // El rastreo de Costa Rica (0.11.0, 19 dic 2026): solo lee las páginas de rastreo y de la respuesta no pasa el contacto del cliente.
  const rastreo = ext("lectores/rastreo.js");
  for (const prohibida of ["d.client", "phone", "email", "localStorage", "document.cookie"]) assert.ok(!rastreo.includes(prohibida), prohibida);
  // SISCORE (0.8.0, 12 nov 2026): el lector solo consulta (informe y rastreo); nunca las páginas que anulan o crean.
  const siscore = ext("lectores/siscore.js");
  for (const prohibida of ["guias_anular", "crea_recogida", "confirma_gestion", "credito_v2", "planilla.php"]) assert.ok(!siscore.includes(prohibida), prohibida);
  // Solo la página del sistema: ninguna página de localhost puede usar la sesión de Dropi (auditoría 27 oct 2026).
  assert.deepEqual(m.content_scripts[0].matches, ["https://mom-beta-proveduria.vercel.app/*"]);
  assert.ok(ext("fondo.js").includes(`remitente.origin !== SISTEMA`));
  assert.ok(!m.permissions.includes("tabs") && !m.permissions.includes("cookies"));
});

test("la sesión de Panamá tiene que ser la de proveedor ECOMFIVE y no estar por vencer", () => {
  const ahora = Date.parse("2026-10-26T15:00:00Z");
  const base = { hay: true, tipoUsuario: "SUPPLIER", tienda: "ECOMFIVE", vence: "2026-10-26T23:00:00Z" };
  assert.equal(sesionValida("pa", base, ahora), "ok");
  assert.equal(sesionValida("pa", null, ahora), "sin_sesion");
  assert.equal(sesionValida("pa", { ...base, hay: false }, ahora), "sin_sesion");
  assert.equal(sesionValida("pa", { ...base, tipoUsuario: "DROPSHIPPER" }, ahora), "otra_cuenta");
  assert.equal(sesionValida("pa", { ...base, tienda: "OTRA" }, ahora), "otra_cuenta");
  assert.equal(sesionValida("pa", { ...base, vence: "2026-10-26T15:00:30Z" }, ahora), "vencida");
  assert.equal(CUENTAS.pa.origen, "https://app.dropi.pa");
  // «Descubrir proveedores» de México: cualquier cuenta que no sea de proveedor (la de proveedor no ve el catálogo).
  assert.equal(sesionCatalogoMx({ hay: true, tipoUsuario: "DROPSHIPPER", tienda: null, vence: null }, ahora), "ok");
  assert.equal(sesionCatalogoMx({ hay: true, tipoUsuario: "SUPPLIER", tienda: "X", vence: null }, ahora), "otra_cuenta");
});

test("México en «Actualizar datos»: la cuenta de proveedor de app.dropi.mx, sus partes y sus archivos", () => {
  const mx = PARTES.filter((p) => p.pais === "mx");
  assert.deepEqual(mx.map((p) => p.tipo), ["pedidos", "cartera", "retiros", "stock", "ventas", "competencia", "droplatam_productos", "droplatam_pedidos", "droplatam_cartera", "droplatam_retiros", "droplatam_ventas", "droplatam_competencia"]);
  assert.deepEqual(lectoresDe(mx.map((p) => p.clave)), LECTORES_PAIS.mx);
  assert.equal(CUENTAS.mx.origen, "https://app.dropi.mx");
  assert.equal(archivoSubido("proveedor_mx", "pedidos"), "pedidosmx");
  assert.match(`${archivoSubido("ventas_mx", "movimientos")}.json`, /^[a-z]+\.json$/);
  const ahora = Date.parse("2026-10-30T15:00:00Z");
  assert.equal(sesionValida("mx", { hay: true, tipoUsuario: "SUPPLIER", tienda: "ECOMFIVE", vence: null }, ahora), "ok");
  assert.equal(sesionValida("mx", { hay: true, tipoUsuario: "DROPSHIPPER", tienda: null, vence: null }, ahora), "otra_cuenta");
  // La primera vez (y «Traer historial») trae todo: desde el 1 de julio de 2024.
  assert.deepEqual(diasPrimeraLectura("mx", new Date("2026-10-30T15:00:00Z")), { pedidos: 852, cartera: 852 });
  // La extensión acepta los mismos días como máximo.
  assert.ok(ext("fondo.js").includes(`x <= ${MAX_DIAS_LECTURA}`));
});

test("Costa Rica: sus partes, sus lectores en app.dropi.cr y sus archivos con otro nombre que los de Panamá", () => {
  const cr = PARTES.filter((p) => p.pais === "cr");
  assert.deepEqual(cr.map((p) => p.tipo), ["pedidos", "cartera", "retiros", "stock", "ventas", "competencia", "drop_productos", "drop_ventas", "dunamixfy_productos", "dunamixfy_ventas", "effi"]);
  assert.deepEqual(lectoresDe(cr.map((p) => p.clave)), LECTORES_PAIS.cr);
  assert.deepEqual(lectoresDe(["ventas_cr", "pedidos"]), ["proveedor", "ventas_cr"]);
  assert.equal(CUENTAS.cr.origen, "https://app.dropi.cr");
  assert.equal(archivoSubido("proveedor", "pedidos"), "pedidos");
  assert.equal(archivoSubido("proveedor_cr", "pedidos"), "pedidoscr");
  // Los nombres de Costa Rica pasan el filtro de la extensión (solo letras antes de .json).
  assert.match(`${archivoSubido("ventas_cr", "movimientos")}.json`, /^[a-z]+\.json$/);
  // La cuenta de proveedor de Costa Rica, sin exigir el nombre de la tienda; una de dropshipper no sirve.
  const ahora = Date.parse("2026-10-28T15:00:00Z");
  assert.equal(sesionValida("cr", { hay: true, tipoUsuario: "SUPPLIER", tienda: "ECOMFIVE CR", vence: null }, ahora), "ok");
  assert.equal(sesionValida("cr", { hay: true, tipoUsuario: "DROPSHIPPER", tienda: null, vence: null }, ahora), "otra_cuenta");
});

test("Dunamixfy (9 nov 2026): su lector en dunamixfy.cr con la cuenta de proveedor, sin nada del cliente", () => {
  assert.deepEqual(LECTORES.dunamixfy_cr.archivos.map((a) => archivoSubido("dunamixfy_cr", a)), ["dunamixfycr", "dunamixfyventascr"]);
  for (const a of LECTORES.dunamixfy_cr.archivos) assert.match(`${archivoSubido("dunamixfy_cr", a)}.json`, /^[a-z]+\.json$/);
  assert.equal(CUENTAS.duna.origen, "https://dunamixfy.cr");
  assert.equal(sesionValida("duna", { hay: true, tipoUsuario: "SUPPLIER", tienda: null, vence: null }), "ok");
  assert.equal(sesionValida("duna", { hay: true, tipoUsuario: "DROPSHIPPER", tienda: null, vence: null }), "otra_cuenta");
  const lector = ext("lectores/dunamixfy.js").replace(/^\s*\/\/.*$/gm, "");
  for (const campo of ["customer", "customerName", "shippingAddress", "shippingCity", "phone", "email"]) assert.ok(!new RegExp(`\\.${campo}\\b`).test(lector), campo);
});

test("Costa Rica también trae Drop (con la cuenta de proveedor de Drop) y Effi (por la API, sin extensión)", () => {
  assert.deepEqual(LECTORES_PAIS.cr, ["proveedor_cr", "ventas_cr", "competencia_cr", "drop_cr", "dunamixfy_cr", "effi_cr"]);
  assert.equal(sitioDe("drop_cr"), "drop");
  assert.equal(sitioDe("ventas_cr"), "cr");
  assert.ok(sinExtension("effi_cr"));
  assert.ok(!sinExtension("drop_cr"));
  assert.deepEqual(LECTORES.effi_cr.archivos, []);
  // Sus archivos no pisan los de Dropi Costa Rica («pedidoscr») y pasan el filtro de la extensión.
  assert.deepEqual(LECTORES.drop_cr.archivos.map((a) => archivoSubido("drop_cr", a)), ["dropcr", "dropventascr"]);
  for (const a of LECTORES.drop_cr.archivos) assert.match(`${archivoSubido("drop_cr", a)}.json`, /^[a-z]+\.json$/);
  assert.equal(CUENTAS.drop.origen, "https://app.soydrop.com");
  assert.equal(nombreSitio("drop"), "Drop");
  assert.equal(nombreSitio("duna"), "Dunamixfy");
  assert.equal(sitioDe("dunamixfy_cr"), "duna");
  assert.equal(nombreSitio("cr"), "Dropi Costa Rica");
  assert.equal(sesionValida("drop", { hay: true, tipoUsuario: "VENDOR", tienda: null, vence: null }), "ok");
  assert.equal(sesionValida("drop", { hay: true, tipoUsuario: "DROPSHIPPER", tienda: null, vence: null }), "otra_cuenta");
  assert.equal(sesionValida("drop", { hay: false, tipoUsuario: null, tienda: null, vence: null }), "sin_sesion");
  // El lector de Drop no sube nada del cliente.
  const lector = ext("lectores/drop.js");
  for (const campo of ["customer", "address", "phone", "email"]) assert.ok(!new RegExp(`o\\.${campo}|\\.${campo}\\b`).test(lector.replace(/^\/\/.*$/gm, "")), campo);
});

test("la primera lectura (y «Traer historial») de Costa Rica trae desde el 1 de abril de 2026; Panamá, los días de siempre", () => {
  assert.deepEqual(diasPrimeraLectura("cr", new Date("2026-10-29T15:00:00Z")), { pedidos: 212, cartera: 212 });
  // Panamá: «Traer historial completo» llega hasta el 1 de septiembre de 2026 (cierre de septiembre, 19 dic 2026); antes de los 30 días, los de siempre.
  assert.deepEqual(diasPrimeraLectura("pa", new Date("2026-10-29T15:00:00Z")), { pedidos: 59, cartera: 59 });
  assert.equal(diasPrimeraLectura("pa", new Date("2026-09-20T15:00:00Z")), null);
  // Si ya pasaron menos de 30 días desde esa fecha, bastan los de siempre.
  assert.equal(diasPrimeraLectura("cr", new Date("2026-04-20T15:00:00Z")), null);
});

test("qué lectores corren según lo elegido, y quién ve el botón", () => {
  assert.deepEqual(lectoresDe(["ventas"]), ["ventas"]);
  assert.deepEqual(lectoresDe(["stock", "ventas", "pedidos"]), ["proveedor", "ventas"]);
  assert.deepEqual(lectoresDe([]), []);
  assert.equal(PARTES.filter((p) => p.lector === "proveedor").length, LECTORES.proveedor.archivos.length);
  // Quien edita Gestión de IDs Dropi (11 dic 2026), solo en sus países.
  assert.ok(puedeActualizarDropi({ modulos: ["publicaciones-dropi"], modulosSoloLectura: [] }));
  assert.ok(!puedeActualizarDropi({ modulos: ["publicaciones-dropi"], modulosSoloLectura: ["publicaciones-dropi"] }));
  assert.ok(!puedeActualizarDropi({ modulos: ["inventario"], modulosSoloLectura: [] }));
  assert.deepEqual(paisesDropiDe(null), ["pa", "cr", "mx"]);
  assert.deepEqual(paisesDropiDe(["PA", "CR"]), ["pa", "cr"]);
  assert.equal(paisDeSitio("drop"), "cr");
  assert.equal(paisDeSitio("duna"), "cr");
  assert.equal(paisDeSitio("dl"), "mx");
});

test("la competencia de Dropi (1 dic 2026): un lector por país con la sesión de proveedor, que solo lee y pide la extensión 0.8.5", () => {
  for (const l of ["competencia", "competencia_cr", "competencia_mx"] as const) {
    assert.equal(LECTORES[l].archivo, "lectores/competencia.js");
    assert.equal(VERSION_LECTOR[l], "0.8.5");
    assert.match(`${archivoSubido(l, "competencia")}.json`, /^[a-z]+\.json$/);
  }
  assert.equal(archivoSubido("competencia", "competencia"), "competencia");
  assert.equal(archivoSubido("competencia_cr", "competencia"), "competenciacr");
  assert.ok(ext("fondo.js").includes('competencia_mx: { pais: "mx", archivo: "lectores/competencia.js"'));
  const lector = ext("lectores/competencia.js").replace(/^\s*\/\/.*$/gm, "");
  // Solo consulta el catálogo y sube a la dirección firmada: no escribe nada en Dropi.
  assert.ok(lector.includes("/api/products/v4/index"));
  for (const x of ["/update", "/delete", "/create", "method: \"DELETE\""]) assert.ok(!lector.includes(x), x);
  // La extensión es la 0.8.5 o una más nueva (la 0.8.6, 4 dic 2026, suma el vendedor de cada pedido de Drop).
  const [ma, mi, pa] = String(JSON.parse(ext("manifest.json")).version).split(".").map(Number);
  assert.ok(ma > 0 || mi > 8 || (mi === 8 && pa >= 5));
});

test("Droplatam (4 dic 2026): Dropi México con otra marca, con su cuenta de proveedor y sus archivos aparte", () => {
  assert.equal(CUENTAS.dl.origen, "https://mx.droplatam.com.br");
  assert.equal(sitioDe("droplatam_mx"), "dl");
  assert.equal(sitioDe("droplatam_ventas_mx"), "dl");
  assert.deepEqual(LECTORES_PAIS.mx.slice(-3), ["droplatam_mx", "droplatam_ventas_mx", "droplatam_competencia_mx"]);
  // Sus archivos no pisan los de Dropi México.
  assert.equal(archivoSubido("droplatam_mx", "pedidos"), "pedidosdl");
  assert.notEqual(archivoSubido("droplatam_mx", "pedidos"), archivoSubido("proveedor_mx", "pedidos"));
  const ahora = Date.parse("2026-12-04T15:00:00Z");
  assert.equal(sesionValida("dl", { hay: true, tipoUsuario: "SUPPLIER", tienda: "ECOMFIVE", vence: null }, ahora), "ok");
  assert.equal(sesionValida("dl", { hay: true, tipoUsuario: "DROPSHIPPER", tienda: null, vence: null }, ahora), "otra_cuenta");
  // El lector, en mx.droplatam.com.br, usa la API de Dropi México.
  const lector = ext("lectores/dropi-diario.js");
  assert.ok(lector.includes('location.hostname === "mx.droplatam.com.br"'));
  assert.ok(lector.includes('"api.dropi.mx"'));
});

test("Competencia de Droplatam (27 dic 2026, Hernán: Droplatam y Dropi no son lo mismo): su catálogo se lee en su pestaña y se guarda aparte del de Dropi México", () => {
  const p = PARTES.find((x) => x.clave === "droplatam_competencia_mx")!;
  assert.equal(p.tipo, "droplatam_competencia");
  assert.equal(p.pais, "mx");
  assert.equal(sitioDe("droplatam_competencia_mx"), "dl");
  // Su archivo no pisa el de la competencia de Dropi México.
  assert.equal(archivoSubido("droplatam_competencia_mx", "competencia"), "competenciadl");
  assert.notEqual(archivoSubido("droplatam_competencia_mx", "competencia"), archivoSubido("competencia_mx", "competencia"));
  // La extensión que lo trae.
  assert.ok(VERSION_LECTOR.droplatam_competencia_mx);
  assert.ok(ext("fondo.js").includes("droplatam_competencia_mx"));
  // El lector, en mx.droplatam.com.br, usa la API de Dropi México y sube la lectura como México.
  const lector = ext("lectores/competencia.js");
  assert.ok(lector.includes('location.hostname === "mx.droplatam.com.br"'));
  assert.ok(lector.includes('"api.dropi.mx"'));
  assert.ok(lector.includes('droplatam ? "mx"'));
});

test("una carga de ventas o stock de una actualización a mano no se muestra como «Automática» (16 dic 2026)", () => {
  const corridas = [{ partes: { ventas: { fin: "2026-12-16T02:52:11.958Z" }, stock: { fin: "2026-12-16T02:33:46.492Z" } } }];
  assert.equal(cargaDeUnaCorrida("2026-12-16T02:53:53.025+00:00", "ventas", corridas), true);
  assert.equal(cargaDeUnaCorrida("2026-12-16T02:33:44.339+00:00", "stock", corridas), true);
  assert.equal(cargaDeUnaCorrida("2026-12-16T12:00:00Z", "ventas", corridas), false);
  assert.equal(cargaDeUnaCorrida("2026-12-16T02:53:53Z", "cartera", corridas), false);
  assert.equal(cargaDeUnaCorrida("no es fecha", "ventas", corridas), false);
  assert.equal(cargaDeUnaCorrida("2026-12-16T02:53:53Z", "ventas", []), false);
});

test("la actualización automática de Dropi Panamá: de 7 a. m. a 10 p. m. de Panamá, cada 3 horas (16 dic 2026)", () => {
  assert.equal(AUTO_DROPI.pais, "pa");
  const t = (iso: string) => Date.parse(iso);
  // 8:00 a. m. de Panamá = 13:00 UTC. Sin ninguna antes: toca.
  assert.equal(tocaAutomatica(t("2026-12-16T13:00:00Z"), null).toca, true);
  // La última fue a las 6:00 a. m. (11:00 UTC): a las 8:00 todavía no; a las 8:52 sí (margen de 10 minutos).
  assert.deepEqual(tocaAutomatica(t("2026-12-16T13:00:00Z"), "2026-12-16T11:00:00Z"), { toca: false, proxima: "2026-12-16T14:00:00.000Z" });
  assert.equal(tocaAutomatica(t("2026-12-16T13:52:00Z"), "2026-12-16T11:00:00Z").toca, true);
  // 6:30 a. m. de Panamá: espera a las 7:00.
  assert.deepEqual(tocaAutomatica(t("2026-12-16T11:30:00Z"), null), { toca: false, proxima: "2026-12-16T12:00:00.000Z" });
  // 10:30 p. m. de Panamá (03:30 UTC del día siguiente): espera a las 7:00 del día siguiente de Panamá.
  assert.deepEqual(tocaAutomatica(t("2026-12-17T03:30:00Z"), "2026-12-17T01:00:00Z"), { toca: false, proxima: "2026-12-17T12:00:00.000Z" });
  // 9:59 p. m. de Panamá todavía entra.
  assert.equal(tocaAutomatica(t("2026-12-17T02:59:00Z"), "2026-12-16T22:00:00Z").toca, true);
});
