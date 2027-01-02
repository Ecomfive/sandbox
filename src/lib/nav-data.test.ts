import assert from "node:assert/strict";
import { test } from "node:test";
import { FRENTES, agruparPaginas, colapsarGestionDeIds, construirAreas, encontrarSeccionActiva, moduloDeHref, paginaInicialDe, pestanasSinModulo, primeraPestanaPermitida, puedeAbrirPagina } from "./nav-data";
import { PESTANAS_POR_MODULO, hrefDePestana } from "./pestanas";
import { ICONOS_PAGINA } from "./nav-icons";

// Se corre con: npm run test:seguridad (incluye estas pruebas del menú)
const areas = construirAreas([{ nombre: "Dropi", tieneDatos: true }]);
const area = (titulo: string) => areas.find((a) => a.title === titulo);
const hrefs = (titulo: string) => (area(titulo)?.items ?? []).map((i) => i.href);

test("el riel tiene las áreas acordadas y Avisos va oculto", () => {
  assert.deepEqual(
    areas.filter((a) => !a.oculta).map((a) => a.title),
    ["Desempeño", "Testing Lab", "Marketing", "Clientes", "Investigación", "Operación", "Finanzas", "Equipo"],
  );
  assert.equal(area("Avisos")?.oculta, true);
});

test("hay tres frentes y el de tienda se llama Gestión de tienda", () => {
  assert.deepEqual(FRENTES.map((f) => f.titulo), ["Proveeduría", "Gestión de tienda", "Fulfillment"]);
});

test("Compras y Producto están en Operación, no en Marketing", () => {
  for (const ruta of ["/compras", "/producto"]) {
    assert.ok(hrefs("Operación").includes(ruta), `${ruta} en Operación`);
    assert.ok(!hrefs("Marketing").includes(ruta), `${ruta} no en Marketing`);
  }
});

test("Testing Lab: solo Proveeduría, con el recorrido del producto en secciones y en orden", () => {
  const lab = area("Testing Lab");
  assert.deepEqual(lab?.soloFrentes, ["proveeduria"]);
  assert.deepEqual(
    lab?.items.map((i) => `${i.grupo} › ${i.href}`),
    [
      "Fuentes › /drop-killer",
      "Fuentes › /tu-winner",
      "Fuentes › /scraping-proveedores",
      "Fuentes › /instagram",
      "Fuentes › /sugerencias-clientes",
      "Selección › /seleccion-productos",
      "Producción › /creacion-ofertas",
      "Producción › /generador-landings",
      "Resultados › /productos-test",
      "Resultados › /filtro-productos",
    ],
  );
  assert.ok(lab?.items.every((i) => i.frente === "proveeduria"));
});

test("Marketing sigue en el riel y tiene Anuncios Meta y Generador de videos (frente Gestión de tienda)", () => {
  assert.deepEqual(hrefs("Marketing"), ["/anuncios-meta", "/generador-videos"]);
  assert.equal(area("Marketing")?.mostrarVacia, true);
  assert.ok(area("Marketing")?.items.every((i) => i.frente === "tienda"));
});

test("CRM en Clientes e Inteligencia competitiva en Investigación", () => {
  assert.deepEqual(hrefs("Clientes"), ["/crm-dropshippers", "/crm-dropshippers/bandeja"]);
  assert.deepEqual(hrefs("Investigación"), ["/inteligencia-competitiva", "/analisis-competencia"]);
  assert.ok(!hrefs("Operación").includes("/filtro-productos"));
});

test("Usuarios y roles queda afuera de los frentes", () => {
  const usuarios = area("Equipo")?.items.find((i) => i.href === "/usuarios");
  assert.ok(usuarios);
  assert.equal(usuarios.frente, undefined);
});

test("toda página de un área con frentes tiene uno válido (salvo las generales)", () => {
  const validos = new Set(FRENTES.map((f) => f.id));
  for (const a of areas.filter((x) => x.frentes)) {
    for (const i of a.items) assert.ok(i.frente === undefined || validos.has(i.frente), `${i.label}`);
  }
});

test("ninguna página sale dos veces en el menú", () => {
  const todas = areas.flatMap((a) => a.items.map((i) => i.href));
  assert.equal(new Set(todas).size, todas.length);
});

test("una página de Dropi se oculta si Dropi no tiene datos en el país", () => {
  const sinDropi = construirAreas([{ nombre: "Dropi", tieneDatos: false }]);
  const ops = sinDropi.find((a) => a.title === "Operación")?.items.map((i) => i.href);
  assert.ok(!ops?.includes("/pedidos-dropi"));
  assert.ok(ops?.includes("/compras"));
});

test("el área activa se encuentra por la ruta, también en una subpágina", () => {
  assert.equal(encontrarSeccionActiva("/compras/nueva", areas), "Operación");
  assert.equal(encontrarSeccionActiva("/crm-dropshippers/casos", areas), "Clientes");
  assert.equal(encontrarSeccionActiva("/notificaciones", areas), "Avisos");
  assert.equal(encontrarSeccionActiva("/", areas), "Desempeño");
});

test("bodegas, ubicaciones, inventario, compras y producto son del frente Fulfillment; los pedidos de dropshippers, de Proveeduría", () => {
  const frenteDe = (ruta: string) => areas.flatMap((a) => a.items).find((i) => i.href === ruta)?.frente;
  for (const ruta of ["/wms-bodegas", "/wms-ubicaciones", "/inventario", "/alertas", "/compras", "/producto"]) {
    assert.equal(frenteDe(ruta), "fulfillment", ruta);
  }
  assert.equal(frenteDe("/pedidos-dropi"), "proveeduria");
});

test("las fichas de Shopify y de Dropi ya no están en el menú, pero siguen registradas (migas y buscador)", () => {
  const visibles = areas.filter((a) => !a.oculta).flatMap((a) => a.items.map((i) => i.href));
  assert.ok(!visibles.includes("/wms-productos"));
  assert.ok(!visibles.includes("/wms-productos-dropi"));
  const ocultas = areas.filter((a) => a.oculta).flatMap((a) => a.items.map((i) => i.href));
  assert.ok(ocultas.includes("/wms-productos") && ocultas.includes("/wms-productos-dropi"));
  assert.equal(encontrarSeccionActiva("/wms-productos/nuevo", areas), "Fichas de canal");
});

test("cada página del menú tiene su ícono", () => {
  const sinIcono = areas.flatMap((a) => a.items).filter((i) => i.href && !ICONOS_PAGINA[i.href]).map((i) => i.href);
  assert.deepEqual(sinIcono, []);
});

test("sin acceso a una página, la persona cae en la primera suya y nunca en el módulo que la rechazó", () => {
  assert.equal(paginaInicialDe(["dashboard", "compras"]), "/");
  assert.equal(paginaInicialDe(["dashboard", "compras"], "dashboard"), "/compras");
  const sola = paginaInicialDe(["compras"]);
  assert.equal(sola, "/compras");
  // Un rol con un solo módulo cuyas pestañas están todas ocultas no tiene a dónde ir: se queda sin página.
  assert.equal(paginaInicialDe(["compras"], "compras"), null);
  assert.equal(paginaInicialDe([]), null);
});

test("Finanzas es el Portal AF4 360°: sin frentes y agrupado por función", () => {
  const fin = area("Finanzas");
  assert.equal(fin?.panel, "Portal AF4 360°");
  assert.ok(!fin?.frentes);
  assert.deepEqual(
    agruparPaginas(fin?.items ?? []).map((g) => g.grupo),
    ["Dirección", "Tesorería", "Contabilidad y cierre", "Comercial", "Proveeduría Dropi"],
  );
  assert.equal(fin?.items[0].href, "/panel-financiero");
  assert.ok(fin?.items.every((i) => i.grupo), "toda página de Finanzas tiene su grupo");
  assert.equal(encontrarSeccionActiva("/panel-financiero/informe", areas), "Finanzas");
  assert.equal(encontrarSeccionActiva("/proyeccion-caja/precision", areas), "Finanzas");
});

test("agruparPaginas: las sin grupo primero y los grupos en el orden en que aparecen", () => {
  const g = agruparPaginas([
    { label: "B", href: "/b", grupo: "Uno" },
    { label: "A", href: "/a" },
    { label: "C", href: "/c", grupo: "Dos" },
    { label: "D", href: "/d", grupo: "Uno" },
  ]);
  assert.deepEqual(
    g.map((x) => [x.grupo, x.items.map((i) => i.href)]),
    [
      [null, ["/a"]],
      ["Uno", ["/b", "/d"]],
      ["Dos", ["/c"]],
    ],
  );
});

test("sin Dropi, Finanzas no muestra el grupo de proveeduría Dropi", () => {
  const sinDropi = construirAreas([{ nombre: "Dropi", tieneDatos: false }]);
  const grupos = agruparPaginas(sinDropi.find((a) => a.title === "Finanzas")?.items ?? []).map((g) => g.grupo);
  assert.ok(!grupos.includes("Proveeduría Dropi"));
});

test("pestañas de Rentabilidad: juntadas en grupos, cada página en uno solo", async () => {
  const { gruposDePestanas, pestanasDe } = await import("./pestanas");
  const grupos = gruposDePestanas(pestanasDe("/rentabilidad"))!;
  assert.deepEqual(
    grupos.map((g) => [g.etiqueta, g.pestanas.length]),
    [["Rentabilidad", 1], ["Unidad económica", 5], ["Inventario y compras", 4], ["Capital y valor", 2]],
  );
  assert.equal(grupos[1].href, "/rentabilidad/productos");
  assert.equal(gruposDePestanas(pestanasDe("/retiros")), null);
});

test("Gestión de IDs es una sola entrada del menú que sigue a la plataforma elegida y se marca activa en las tres rutas", () => {
  const todos = { plataforma: "drop" as const, codigoPais: "CR", modulos: null };
  const menu = colapsarGestionDeIds(areas, todos);
  const items = menu.flatMap((a) => a.items).filter((i) => i.href?.startsWith("/publicaciones-"));
  assert.equal(items.length, 1);
  assert.equal(items[0].label, "Gestión de IDs");
  assert.equal(items[0].href, "/publicaciones-drop");
  // La entrada se queda en su sitio del menú: en «Productos y canales», después de Producto.
  const opItems = menu.find((a) => a.title === "Operación")!.items;
  const operacion = opItems.map((i) => i.label);
  assert.equal(operacion.indexOf("Gestión de IDs"), operacion.indexOf("Producto") + 1);
  assert.equal(opItems.find((i) => i.label === "Gestión de IDs")!.grupo, "Productos y canales");
  assert.equal(encontrarSeccionActiva("/publicaciones-effi/tareas", menu), "Operación");
  assert.equal(encontrarSeccionActiva("/publicaciones-dropi", menu), "Operación");
  // Con otro país solo existe Dropi; sin el módulo de la elegida, la primera que pueda abrir.
  assert.equal(colapsarGestionDeIds(areas, { ...todos, codigoPais: "PA" }).flatMap((a) => a.items).find((i) => i.label === "Gestión de IDs")!.href, "/publicaciones-dropi");
  assert.equal(colapsarGestionDeIds(areas, { ...todos, modulos: ["publicaciones-effi"] }).flatMap((a) => a.items).find((i) => i.label === "Gestión de IDs")!.href, "/publicaciones-effi");
  // El menú original no cambia: las migas y el buscador siguen viendo las cinco páginas (Dropi, Drop, Effi, Dunamixfy y Droplatam).
  assert.equal(areas.flatMap((a) => a.items).filter((i) => i.href?.startsWith("/publicaciones-")).length, 5);
  assert.equal(encontrarSeccionActiva("/publicaciones-dunamixfy", menu), "Operación");
  assert.equal(encontrarSeccionActiva("/publicaciones-droplatam", menu), "Operación");
  // Con México: Dropi, y Droplatam si es la elegida.
  assert.equal(colapsarGestionDeIds(areas, { plataforma: "droplatam", codigoPais: "MX", modulos: null }).flatMap((a) => a.items).find((i) => i.label === "Gestión de IDs")!.href, "/publicaciones-droplatam");
});

test("Gestión de tienda: entradas con pestañas, cada pestaña con su permiso", () => {
  const tienda = areas.flatMap((a) => a.items).filter((i) => i.frente === "tienda" && i.href !== "/tienda-dashboard").map((i) => i.href);
  assert.deepEqual(tienda.filter((h) => h !== "/tienda-reporteria" && h !== "/anuncios-meta" && h !== "/generador-videos"), ["/tienda-tiendas", "/inventario-despacho", "/tienda-pedidos", "/despacho-ciudad", "/despacho"]);
  // Solo Devoluciones: ve «Envíos Delivery», entra directo a su pestaña y no ve las otras.
  const solo = ["despacho-devoluciones"];
  assert.equal(puedeAbrirPagina(solo, "/despacho-ciudad"), true);
  assert.equal(puedeAbrirPagina(solo, "/tienda-pedidos"), false);
  assert.equal(primeraPestanaPermitida(solo, "/despacho-ciudad"), "/despacho-ciudad/devoluciones");
  assert.equal(paginaInicialDe(solo), "/despacho-ciudad/devoluciones");
  const ocultas = pestanasSinModulo(solo);
  assert.ok(ocultas.includes("/despacho-ciudad") && ocultas.includes("/despacho-ciudad/cambios"));
  assert.ok(!ocultas.includes("/despacho-ciudad/devoluciones"));
  assert.equal(encontrarSeccionActiva("/despacho-ciudad/cambios/nueva", areas), "Operación");
});

test("Envíos Delivery y el inventario de despacho van aparte (25 nov 2026)", () => {
  const entradas = areas.flatMap((a) => a.items);
  assert.equal(entradas.find((i) => i.href === "/despacho-ciudad")?.label, "Envíos Delivery");
  assert.equal(entradas.find((i) => i.href === "/inventario-despacho")?.label, "Inventario despacho");
  assert.deepEqual(PESTANAS_POR_MODULO["/despacho-ciudad"].map((p) => p.etiqueta), ["Hoy", "Reprogramados", "Fallidos", "Devoluciones", "Cambios y reembolsos", "Cierres", "Control de envíos", "Cuentas"]);
  assert.deepEqual(PESTANAS_POR_MODULO["/inventario-despacho"].map((p) => p.etiqueta), ["Mercancía existente", "Solicitud de inventario", "Retiros de bodega", "Archivos de solicitudes"]);
  // Cada entrada sale con sus permisos y no arrastra la otra.
  assert.equal(puedeAbrirPagina(["despacho-ciudad"], "/inventario-despacho"), false);
  assert.equal(puedeAbrirPagina(["despacho-pedir-inventario"], "/despacho-ciudad"), false);
  // Quien solo pide inventario ve la entrada y cae en su pestaña; quien responde cuánto hay entra por la primera.
  assert.equal(puedeAbrirPagina(["despacho-pedir-inventario"], "/inventario-despacho"), true);
  assert.equal(paginaInicialDe(["despacho-pedir-inventario"]), "/inventario-despacho/solicitudes");
  assert.equal(paginaInicialDe(["despacho-cuanto-hay"]), "/inventario-despacho");
  assert.equal(moduloDeHref("/inventario-despacho"), "despacho-cuanto-hay");
});

test("Dashboard de tienda es el único tablero de tiendas: también lo abre quien solo puede comparar (1 ene 2027)", () => {
  assert.equal(puedeAbrirPagina(["tienda-pedidos"], "/tienda-dashboard"), false);
  assert.equal(puedeAbrirPagina(["tienda-tablero"], "/tienda-dashboard"), true);
  assert.equal(primeraPestanaPermitida(["tienda-tablero"], "/tienda-dashboard"), "/tienda-dashboard");
  assert.ok(!areas.flatMap((a) => a.items).some((i) => i.href === "/tienda-tablero"));
});

test("Proveeduría: cinco pestañas que conservan el país y el mes", () => {
  assert.deepEqual(PESTANAS_POR_MODULO["/ventas-dropi"].map((p) => p.etiqueta), ["Resumen", "Ventas", "Inventario", "Dropshippers", "Dinero"]);
  assert.equal(hrefDePestana("/ventas-dropi/dinero", "/ventas-dropi", new URLSearchParams("pais=CR&mes=2026-12&ver=drop")), "/ventas-dropi/dinero?pais=CR&mes=2026-12");
  // Ya no depende de que haya Dropi en el país de la barra: el país se elige en la propia página.
  assert.ok(!areas.flatMap((a) => a.items).find((i) => i.href === "/ventas-dropi")?.dropi);
});

test("Operación se reparte en grupos por tipo de trabajo (22 dic 2026; clientes de fulfillment, 24 dic)", () => {
  const op = area("Operación")!;
  assert.ok(!op.frentes);
  const menu = colapsarGestionDeIds([op], { plataforma: "dropi", codigoPais: "PA", modulos: null })[0];
  assert.deepEqual(
    agruparPaginas(menu.items).map((g) => [g.grupo, g.items.map((i) => i.label)]),
    [
      ["Productos y canales", ["Producto", "Gestión de IDs", "Prepublicación", "Tiendas Shopify"]],
      ["Compras e importación", ["Compras", "Llegadas a puerto"]],
      ["Bodega e inventario", ["Inventario", "Inventario despacho", "Comunicación despacho", "Alertas de inventario", "Bodegas", "Ubicaciones"]],
      ["Clientes de fulfillment", ["Cuentas de clientes"]],
      ["Pedidos y despacho", ["Pedidos de tienda", "Envíos Delivery", "Despacho"]],
      ["Reportería y cierres", ["Reportería de pedidos", "Reportería Dropi"]],
    ]
  );
});
