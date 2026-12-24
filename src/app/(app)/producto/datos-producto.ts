import { traerTodasConError, traerTodasLasFilas } from "@/lib/supabase/paginar";
import { puedeVerPais } from "@/lib/paises-permitidos";
import { compraCuenta } from "@/lib/compras/cuenta";
import { compararOpciones } from "@/lib/wms/talla";
import { idsDeDropi } from "@/lib/publicaciones/sincronizar-dropi";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { UsuarioActual } from "@/lib/auth";
import type { Asociacion, FilaProducto, ReferenciasTest, TestProducto } from "./def-producto";
import { cargarBodegasWms, cargarConteos } from "@/lib/wms/wms-activo-servidor";
import { resumenWmsDeVariantes, wmsDeProducto } from "@/lib/wms/wms-activo";

interface ProductoBd {
  id: string;
  codigo: string;
  nombre: string;
  tipo: string;
  clase: string;
  codigo_barras: string | null;
  codigo_barras_origen: string | null;
  maneja_vencimiento: boolean;
  dias_aviso_vencimiento: number | null;
  es_fisico: boolean;
  embalaje: string | null;
  largo: number | null;
  ancho: number | null;
  alto: number | null;
  unidad_medida: string;
  peso: number | null;
  unidad_peso: string;
  pais_origen: string | null;
  codigo_sa: string | null;
  creado_en: string;
  padre_id: string | null;
  opciones: Record<string, string> | null;
  opciones_variantes: { nombre: string; valores: string[] }[] | null;
}

const unoDe = <T,>(r: T | T[] | null): T | null => (Array.isArray(r) ? (r[0] ?? null) : r);

/**
 * Todo lo que necesita la ficha de un producto y la lista de Producto: las filas (con sus asociaciones, tests, compras y
 * variantes), la lista de productos simples para armar un compuesto y la referencia del «Resultado del
 * test». La usan la página de Producto y la ficha que se abre desde otros módulos (`obtenerProductoParaFicha`).
 */
export async function cargarProductos(usuario: UsuarioActual, supabase: SupabaseClient, codigoPais: string) {
  // Todos los productos, paginando: cada consulta devuelve 1 000 filas como máximo y el catálogo ya pasa de ahí (sin paginar se
  // perdían los más antiguos).
  const { data: productos } = await traerTodasConError<ProductoBd>((desde, hasta) =>
    supabase
      .from("skus_maestros")
      .select("id, codigo, nombre, tipo, clase, codigo_barras, codigo_barras_origen, maneja_vencimiento, dias_aviso_vencimiento, es_fisico, embalaje, largo, ancho, alto, unidad_medida, peso, unidad_peso, pais_origen, codigo_sa, creado_en, padre_id, opciones, opciones_variantes")
      .order("creado_en", { ascending: false })
      .order("id")
      .range(desde, hasta),
  );
  const lista: ProductoBd[] = productos ?? [];
  // Los productos con el stock general pendiente de repartir entre sus variantes (migración 0273). Va aparte: sin la migración la columna no existe y la lista se carga igual.
  const { data: filasPendientes } = await supabase.from("skus_maestros").select("id").eq("reparto_pendiente", true);
  const repartoPendiente = new Set(((filasPendientes ?? []) as { id: string }[]).map((f) => f.id));

  // «Ya se compra como» (migración 1041). Va aparte: sin la migración la tabla no existe y la lista se carga igual.
  const { data: filasComo } = await supabase.from("producto_comprado_como").select("sku_maestro_id, como_sku_id");
  const comoDe = new Map(((filasComo ?? []) as { sku_maestro_id: string; como_sku_id: string }[]).filter((f) => f.sku_maestro_id !== f.como_sku_id).map((f) => [f.sku_maestro_id, f.como_sku_id]));

  // Los países donde se decidió «Pedir» en «Dónde se vende» (migración 1042). Va aparte: sin la migración la lista se carga igual.
  const { data: filasPedir } = await supabase.from("producto_mercado").select("sku_maestro_id, cantidad, paises(codigo)").eq("decision", "pedir");
  const pedirPorId = new Map<string, { pais: string; cantidad: number | null }[]>();
  for (const f of (filasPedir ?? []) as { sku_maestro_id: string; cantidad: number | null; paises: unknown }[]) {
    const pais = unoDe(f.paises as { codigo: string } | { codigo: string }[] | null)?.codigo ?? "";
    if (!pais || !puedeVerPais(usuario.paisesPermitidos, pais)) continue;
    pedirPorId.set(f.sku_maestro_id, [...(pedirPorId.get(f.sku_maestro_id) ?? []), { pais, cantidad: f.cantidad === null ? null : Number(f.cantidad) }]);
  }

  // En qué países ya lo vende la competencia (migración 1100). Va aparte: sin la migración la lista se carga igual.
  const seVendePorId = new Map<string, FilaProducto["seVende"]>();
  const filasVende = await traerTodasConError<{ sku_maestro_id: string; mismos: number; parecidos: number; proveedores: string[] | null; paises: unknown }>((desde, hasta) =>
    supabase.from("producto_competencia").select("sku_maestro_id, mismos, parecidos, proveedores, paises(codigo)").order("sku_maestro_id").order("pais_id").range(desde, hasta),
  );
  for (const f of filasVende.data ?? []) {
    const pais = unoDe(f.paises as { codigo: string } | { codigo: string }[] | null)?.codigo ?? "";
    if (!pais || !puedeVerPais(usuario.paisesPermitidos, pais)) continue;
    seVendePorId.set(f.sku_maestro_id, [...(seVendePorId.get(f.sku_maestro_id) ?? []), { pais, mismos: f.mismos, parecidos: f.parecidos, proveedores: f.proveedores ?? [] }]);
  }

  // Los componentes de cada compuesto y lo enlazado a cada producto. Se trae lo que tiene enlace (no un `in` con todos los
  // ids: la dirección sería enorme).
  const [componentesFilas, variantes, dropi, enPedidos, fotos, numeros, lineasCompra, tests, winners, categorias, publicaciones, stockDropi] = await Promise.all([
    traerTodasConError<{ combo_id: string; componente_id: string; cantidad: number; componente: unknown }>((desde, hasta) =>
      supabase.from("sku_maestro_componentes").select("combo_id, componente_id, cantidad, componente:componente_id(codigo)").order("combo_id").order("componente_id").range(desde, hasta),
    ),
    supabase
      .from("wms_producto_variantes")
      .select("sku_maestro_id, opciones, wms_productos(id, titulo, estado, paises(codigo))")
      .not("sku_maestro_id", "is", null),
    supabase.from("wms_dropi_productos").select("sku_maestro_id, nombre, publicacion, archivado, paises(codigo)").not("sku_maestro_id", "is", null),
    supabase.from("productos").select("sku_maestro_id, nombre, paises(codigo)").not("sku_maestro_id", "is", null),
    // La foto va aparte: sin la migración 0086 la columna no existe y la lista se carga igual, sin fotos.
    traerTodasConError<{ id: string; foto_url: string }>((desde, hasta) => supabase.from("skus_maestros").select("id, foto_url").not("foto_url", "is", null).order("id").range(desde, hasta)),
    // El N.º correlativo va aparte: sin la migración 0089 la columna no existe y la lista se carga igual.
    traerTodasConError<{ id: string; numero: number }>((desde, hasta) => supabase.from("skus_maestros").select("id, numero").order("id").range(desde, hasta)),
    traerTodasLasFilas<{ sku_maestro_id: string; compra_id: string; cantidad_pedida: number; wms_compras: unknown }>((desde, hasta) =>
      supabase.from("wms_compra_items").select("sku_maestro_id, compra_id, cantidad_pedida, wms_compras(numero, creado_en, etapa, anulada_en, paises(codigo))").order("id").range(desde, hasta),
    ),
    // Los tests de Test productos vinculados a cada producto (migración 0099), solo para quien puede abrir Test productos.
    usuario.modulos.includes("productos-test")
      ? traerTodasConError<Record<string, unknown>>((desde, hasta) =>
          supabase
            .from("wms_productos_test")
            .select("id, nombre, sku_maestro_id, estado, test_numero, fecha_test, metrica_oferta, metrica_gasto, metrica_compras, metrica_cpa, metrica_ctr, metrica_hook_rate, metrica_cvr, paises(codigo)")
            .not("sku_maestro_id", "is", null)
            .order("fecha_test", { ascending: false, nullsFirst: false })
            .order("id")
            .range(desde, hasta),
        )
      : Promise.resolve({ data: [] as never[] }),
    // Los winners de Test productos: su promedio es la referencia del «Resultado del test» en la ficha.
    usuario.modulos.includes("productos-test")
      ? traerTodasConError<Record<string, unknown>>((desde, hasta) =>
          supabase.from("wms_productos_test").select("metrica_compras, metrica_ctr, metrica_hook_rate, metrica_cvr, paises(codigo)").in("estado", ["winner", "enviado_a_compras"]).order("id").range(desde, hasta),
        )
      : Promise.resolve({ data: [] as never[] }),
    // La categoría (taxonomía de Shopify) va aparte: sin la migración 0113 la columna no existe y la lista se carga igual.
    traerTodasConError<{ id: string; categoria_id: string; categoria_revisar: boolean; categorias_productos: unknown }>((desde, hasta) =>
      supabase.from("skus_maestros").select("id, categoria_id, categoria_revisar, categorias_productos(ruta)").not("categoria_id", "is", null).order("id").range(desde, hasta),
    ),
    // El nombre con que está cada producto en Dropi: el de sus publicaciones vinculadas (migración 0116; sin ella, nada).
    supabase.from("dropi_publicaciones").select("id, sku_maestro_id, nombre, dropi_id, estado, paises(codigo)").not("sku_maestro_id", "is", null),
    // El stock en Dropi de nuestros productos (la última lectura de «Mis productos», migración 0131; sin ella, sin stock).
    traerTodasConError<{ pais_id: string; dropi_producto_id: number; stock: number | null; paises: unknown }>((desde, hasta) =>
      supabase.from("dropi_productos_proveedor").select("pais_id, dropi_producto_id, stock, paises(codigo)").order("pais_id").order("dropi_producto_id").range(desde, hasta),
    ),
  ]);
  const nombresDropiPorSku = new Map<string, FilaProducto["nombresDropi"]>();
  const publicacionesOrdenadas = [...((publicaciones.error ? [] : publicaciones.data) ?? [])].sort((a, b) => Number(a.estado === "archivado") - Number(b.estado === "archivado"));
  for (const pub of publicacionesOrdenadas) {
    const pais = unoDe(pub.paises as { codigo: string } | { codigo: string }[] | null)?.codigo ?? "";
    if (!puedeVerPais(usuario.paisesPermitidos, pais || null)) continue;
    const id = pub.sku_maestro_id as string;
    const nombre = String(pub.nombre ?? "").trim();
    const actuales = nombresDropiPorSku.get(id) ?? [];
    if (!nombre || actuales.some((n) => n.nombre === nombre && n.pais === pais)) continue;
    nombresDropiPorSku.set(id, [...actuales, { id: String(pub.id), nombre, pais, dropiId: String(pub.dropi_id ?? ""), archivada: pub.estado === "archivado" }]);
  }
  // Unidades en Dropi de cada producto: la suma de los productos de Dropi de sus publicaciones abiertas (cada ID una vez) **del país
  // de la barra** (2 nov 2026, pedido de Hernán: «el inventario de todos los países están unidos»; antes sumaba Panamá, Costa Rica y
  // México y el mismo total salía en todos).
  const stockPorDropi = new Map(
    (stockDropi.error ? [] : (stockDropi.data ?? [])).map((s) => [`${unoDe(s.paises as { codigo: string } | { codigo: string }[] | null)?.codigo ?? ""}:${s.dropi_producto_id}`, Number(s.stock ?? 0)]),
  );
  const stockDropiPorSku = new Map<string, number>();
  const idsContados = new Set<string>();
  for (const pub of publicacionesOrdenadas) {
    if (pub.estado === "archivado") continue;
    const pais = unoDe(pub.paises as { codigo: string } | { codigo: string }[] | null)?.codigo ?? "";
    if (pais !== codigoPais || !puedeVerPais(usuario.paisesPermitidos, pais || null)) continue;
    for (const id of idsDeDropi(pub.dropi_id as string | null)) {
      const clave = `${pais}:${id}`;
      const stock = stockPorDropi.get(clave);
      if (stock === undefined || idsContados.has(`${pub.sku_maestro_id}:${clave}`)) continue;
      idsContados.add(`${pub.sku_maestro_id}:${clave}`);
      stockDropiPorSku.set(pub.sku_maestro_id as string, (stockDropiPorSku.get(pub.sku_maestro_id as string) ?? 0) + stock);
    }
  }
  const categoriaPorId = new Map(
    categorias.error
      ? []
      : (categorias.data ?? []).map((c) => [c.id, { id: c.categoria_id, ruta: (unoDe(c.categorias_productos as { ruta: string } | { ruta: string }[] | null)?.ruta ?? "") as string, revisar: !!c.categoria_revisar }]),
  );
  const deWinners = ((winners.data ?? []) as Record<string, unknown>[]).filter((w) =>
    puedeVerPais(usuario.paisesPermitidos, unoDe(w.paises as { codigo: string } | { codigo: string }[] | null)?.codigo ?? null),
  );
  const promedioDe = (campo: string) => {
    const v = deWinners.map((w) => w[campo]).filter((x) => x !== null && x !== undefined).map(Number);
    return v.length ? v.reduce((t, x) => t + x, 0) / v.length : null;
  };
  const referenciasTest: ReferenciasTest = { compras: promedioDe("metrica_compras"), ctr: promedioDe("metrica_ctr"), hook: promedioDe("metrica_hook_rate"), cvr: promedioDe("metrica_cvr") };
  const numero = (v: unknown) => (v === null || v === undefined ? null : Number(v));
  const testsPorId = new Map<string, TestProducto[]>();
  for (const t of (tests.data ?? []) as Record<string, unknown>[]) {
    const pais = unoDe(t.paises as { codigo: string } | { codigo: string }[] | null)?.codigo ?? null;
    if (!puedeVerPais(usuario.paisesPermitidos, pais)) continue;
    const id = t.sku_maestro_id as string;
    testsPorId.set(id, [
      ...(testsPorId.get(id) ?? []),
      {
        id: t.id as string,
        nombre: t.nombre as string,
        pais,
        estado: t.estado as string,
        testNumero: (t.test_numero as string | null) ?? null,
        fechaTest: (t.fecha_test as string | null) ?? null,
        oferta: numero(t.metrica_oferta),
        gasto: numero(t.metrica_gasto),
        compras: numero(t.metrica_compras),
        cpa: numero(t.metrica_cpa),
        ctr: numero(t.metrica_ctr),
        hook: numero(t.metrica_hook_rate),
        cvr: numero(t.metrica_cvr),
        via: null,
      },
    ]);
  }
  // Un test de un «2x1» queda vinculado al compuesto (así se importó): su producto simple también lo muestra, marcado con el
  // nombre del compuesto (13 oct 2026: la lona simple no mostraba el winner de su 2x1). Primero van los tests propios.
  const nombreProducto = new Map(lista.map((p) => [p.id as string, p.nombre as string]));
  const deCombos = new Map<string, TestProducto[]>();
  for (const fila of componentesFilas.data ?? []) {
    const delCombo = (testsPorId.get(fila.combo_id) ?? []).filter((t) => t.via === null);
    if (!delCombo.length) continue;
    const via = nombreProducto.get(fila.combo_id) ?? "compuesto";
    deCombos.set(fila.componente_id, [...(deCombos.get(fila.componente_id) ?? []), ...delCombo.map((t) => ({ ...t, via }))]);
  }
  for (const [id, extra] of deCombos) testsPorId.set(id, [...(testsPorId.get(id) ?? []), ...extra]);
  const numeroPorId = new Map(numeros.error ? [] : ((numeros.data ?? []) as { id: string; numero: number }[]).map((n) => [n.id, Number(n.numero)]));
  const fotoPorId = new Map(((fotos.data ?? []) as { id: string; foto_url: string }[]).map((f) => [f.id, f.foto_url]));
  // Una variante sin foto propia usa la de su producto principal (9 nov 2026): la migración 0258 también la copia en la base, pero esto
  // cubre las variantes que todavía no la tienen.
  for (const p of lista) {
    const deSuPadre = p.padre_id ? fotoPorId.get(p.padre_id as string) : undefined;
    if (p.padre_id && !fotoPorId.has(p.id as string) && deSuPadre) fotoPorId.set(p.id as string, deSuPadre);
  }
  // Unidades compradas por producto (las líneas vinculadas en Compras); un producto con variantes suma las de sus variantes.
  const padreDe = new Map(lista.filter((p) => p.padre_id).map((p) => [p.id as string, p.padre_id as string]));
  const compradoPorId = new Map<string, number>();
  // En qué países ya hay compra de cada producto (para que «Pedir» deje de estar pendiente cuando ya se compró allí).
  const paisesCompradosPorId = new Map<string, Set<string>>();
  // En qué órdenes está cada producto y la última (por su fecha de creación), para la tarjeta de la lista.
  const ordenesPorId = new Map<string, Map<string, { numero: number; fecha: string }>>();
  for (const l of lineasCompra) {
    // Solo lo comprado en los países que la persona puede ver (migración 0087).
    const compra = (Array.isArray(l.wms_compras) ? l.wms_compras[0] : l.wms_compras) as { numero: number; creado_en: string; etapa: string; anulada_en: string | null; paises: { codigo: string } | { codigo: string }[] | null } | null;
    // Una compra anulada o descartada no cuenta (`compraCuenta`).
    if (compra && !compraCuenta({ etapa: compra.etapa, anulada: compra.anulada_en })) continue;
    const paisCompra = compra ? ((Array.isArray(compra.paises) ? compra.paises[0] : compra.paises)?.codigo ?? null) : null;
    if (!puedeVerPais(usuario.paisesPermitidos, paisCompra)) continue;
    const n = Number(l.cantidad_pedida);
    const padre = padreDe.get(l.sku_maestro_id);
    for (const id of padre ? [l.sku_maestro_id, padre] : [l.sku_maestro_id]) {
      compradoPorId.set(id, (compradoPorId.get(id) ?? 0) + n);
      if (paisCompra) paisesCompradosPorId.set(id, (paisesCompradosPorId.get(id) ?? new Set<string>()).add(paisCompra));
      if (compra) {
        const m = ordenesPorId.get(id) ?? new Map<string, { numero: number; fecha: string }>();
        m.set(l.compra_id, { numero: Number(compra.numero), fecha: compra.creado_en });
        ordenesPorId.set(id, m);
      }
    }
  }
  const comprasDe = (id: string): FilaProducto["compras"] => {
    const ordenes = [...(ordenesPorId.get(id)?.values() ?? [])];
    const ultima = ordenes.sort((a, b) => b.fecha.localeCompare(a.fecha))[0];
    return { ordenes: ordenes.length, ultima: ultima ? { oc: `OC-${String(ultima.numero).padStart(4, "0")}`, fecha: ultima.fecha.slice(0, 10) } : null };
  };

  const componentesPorCombo = new Map<string, string[]>();
  const listaPorCombo = new Map<string, FilaProducto["listaComponentes"]>();
  const nombrePorId = new Map(lista.map((p) => [p.id as string, p.nombre as string]));
  for (const fila of componentesFilas.data ?? []) {
    const componente = unoDe(fila.componente as unknown as { codigo: string } | { codigo: string }[] | null);
    if (!componente) continue;
    componentesPorCombo.set(fila.combo_id, [...(componentesPorCombo.get(fila.combo_id) ?? []), `${fila.cantidad}× ${componente.codigo}`]);
    const idComponente = fila.componente_id as string;
    listaPorCombo.set(fila.combo_id, [
      ...(listaPorCombo.get(fila.combo_id) ?? []),
      { id: idComponente, codigo: componente.codigo, nombre: nombrePorId.get(idComponente) ?? componente.codigo, foto: null, cantidad: Number(fila.cantidad) },
    ]);
  }

  const asociacionesPorSku = new Map<string, Asociacion[]>();
  const agregar = (id: string, a: Asociacion) => asociacionesPorSku.set(id, [...(asociacionesPorSku.get(id) ?? []), a]);
  for (const v of variantes.data ?? []) {
    const p = unoDe(v.wms_productos as unknown as { id: string; titulo: string; estado: string; paises: { codigo: string } | { codigo: string }[] | null } | null);
    if (!p) continue;
    const opciones = Object.values((v.opciones ?? {}) as Record<string, string>).join(" / ");
    agregar(v.sku_maestro_id as string, {
      tipo: "shopify",
      nombre: opciones ? `${p.titulo} (${opciones})` : p.titulo,
      detalle: `${unoDe(p.paises)?.codigo ?? "—"} · ${p.estado}`,
      href: `/wms-productos/${p.id}`,
    });
  }
  for (const p of dropi.data ?? []) {
    agregar(p.sku_maestro_id as string, {
      tipo: "dropi",
      nombre: p.nombre as string,
      detalle: `${unoDe(p.paises as unknown as { codigo: string } | { codigo: string }[] | null)?.codigo ?? "—"} · ${p.archivado ? "archivado" : p.publicacion}`,
      href: "/wms-productos-dropi",
    });
  }
  for (const p of enPedidos.data ?? []) {
    agregar(p.sku_maestro_id as string, {
      tipo: "pedidos",
      nombre: p.nombre as string,
      detalle: unoDe(p.paises as unknown as { codigo: string } | { codigo: string }[] | null)?.codigo ?? "—",
      href: null,
    });
  }

  // Las variantes de cada producto y el padre de cada variante.
  const porId = new Map(lista.map((p) => [p.id as string, p]));
  const variantesPorPadre = new Map<string, FilaProducto["variantes"]>();
  for (const p of lista) {
    if (!p.padre_id) continue;
    const v = { id: p.id as string, codigo: p.codigo as string, nombre: p.nombre as string, opciones: (p.opciones ?? {}) as Record<string, string>, barras: (p.codigo_barras as string | null) ?? null, barrasOrigen: (p.codigo_barras_origen as string | null) ?? null, foto: fotoPorId.get(p.id as string) ?? null };
    variantesPorPadre.set(p.padre_id, [...(variantesPorPadre.get(p.padre_id) ?? []), v]);
  }

  // Las unidades en Dropi de un producto con variantes son la suma de las de sus variantes (y las suyas, si las tuviera).
  const stockDropiDe = (id: string): number | null => {
    const propios = stockDropiPorSku.get(id);
    const deVariantes = (variantesPorPadre.get(id) ?? []).map((v) => stockDropiPorSku.get(v.id)).filter((n): n is number => n !== undefined);
    return propios === undefined && deVariantes.length === 0 ? null : (propios ?? 0) + deVariantes.reduce((t, n) => t + n, 0);
  };

  const compradoComoDe = (id: string): FilaProducto["compradoComo"] => {
    const como = porId.get(comoDe.get(id) ?? "");
    return como ? { id: como.id, codigo: como.codigo, nombre: como.nombre, numero: numeroPorId.get(como.id) ?? null } : null;
  };

  // Las etiquetas del WMS (24 dic 2026): cuándo se contó cada producto en las bodegas propias del país. Sin la migración 1217 o sin bodegas, ninguna.
  const { data: bodegasDelPais } = await supabase.from("wms_bodegas").select("id, nombre, paises!inner(codigo)").eq("tipo", "propia").eq("activa", true).eq("paises.codigo", codigoPais);
  const propias = ((bodegasDelPais ?? []) as { id: string; nombre: string }[]).map((b) => ({ id: b.id, nombre: b.nombre }));
  const [bodegasWms, conteosWms] = propias.length ? await Promise.all([cargarBodegasWms(supabase, propias), cargarConteos(supabase, propias.map((b) => b.id))]) : [[], new Map()];
  const wmsDe = (id: string, tipo: unknown, clase: unknown) => (tipo === "combo" || clase === "test" ? null : wmsDeProducto(conteosWms.get(id), bodegasWms));
  const wmsDeVariantes = (id: string) => {
    const hijas = variantesPorPadre.get(id) ?? [];
    const hechas = hijas.map((v) => ({ wms: wmsDeProducto(conteosWms.get(v.id), bodegasWms) }));
    const r = resumenWmsDeVariantes(hechas);
    const primera = hechas.find((h) => h.wms)?.wms;
    return r.contadas > 0 && primera ? { ...r, bodega: primera.bodega } : null;
  };

  const filas: FilaProducto[] = lista.map((p) => ({
    id: p.id,
    codigo: p.codigo,
    nombre: p.nombre,
    tipo: p.tipo,
    clase: p.clase,
    codigoBarras: p.codigo_barras,
    codigoBarrasOrigen: p.codigo_barras_origen,
    manejaVencimiento: p.maneja_vencimiento,
    diasAvisoVencimiento: p.dias_aviso_vencimiento,
    envio: {
      esFisico: p.es_fisico,
      embalaje: p.embalaje,
      largo: p.largo === null ? null : Number(p.largo),
      ancho: p.ancho === null ? null : Number(p.ancho),
      alto: p.alto === null ? null : Number(p.alto),
      unidadMedida: p.unidad_medida,
      peso: p.peso === null ? null : Number(p.peso),
      unidadPeso: p.unidad_peso,
      paisOrigen: p.pais_origen,
      codigoSa: p.codigo_sa,
    },
    numero: numeroPorId.get(p.id) ?? null,
    categoria: categoriaPorId.get(p.id) ?? null,
    foto: fotoPorId.get(p.id) ?? null,
    unidadesCompradas: compradoPorId.get(p.id) ?? 0,
    componentes: p.tipo === "combo" ? (componentesPorCombo.get(p.id) ?? []).join(", ") : "",
    listaComponentes: p.tipo === "combo" ? (listaPorCombo.get(p.id) ?? []).map((c) => ({ ...c, foto: fotoPorId.get(c.id) ?? null })) : [],
    compras: comprasDe(p.id),
    // «Pedir» sigue pendiente mientras no haya compra de ese producto en ese país.
    porPedir: (pedirPorId.get(p.id) ?? []).filter((x) => !paisesCompradosPorId.get(p.id)?.has(x.pais)).sort((a, b) => a.pais.localeCompare(b.pais)),
    seVende: (seVendePorId.get(p.id) ?? []).sort((a, b) => a.pais.localeCompare(b.pais)),
    // Un pack o combo se compra por sus componentes: con todos comprados no es un «winner sin comprar» (17 dic 2026).
    componentesComprados:
      p.tipo === "combo" && (listaPorCombo.get(p.id) ?? []).length > 0 && (listaPorCombo.get(p.id) ?? []).every((c) => (ordenesPorId.get(c.id)?.size ?? 0) > 0 || comoDe.has(c.id)),
    compradoComo: compradoComoDe(p.id),
    creado: p.creado_en.slice(0, 10),
    // Un producto con variantes muestra lo de sus variantes (sus publicaciones y fichas cuelgan de ellas): así no sale «sin conectar».
    asociaciones: [...(asociacionesPorSku.get(p.id) ?? []), ...(variantesPorPadre.get(p.id) ?? []).flatMap((v) => asociacionesPorSku.get(v.id) ?? [])],
    nombresDropi: [...(nombresDropiPorSku.get(p.id) ?? []), ...(variantesPorPadre.get(p.id) ?? []).flatMap((v) => nombresDropiPorSku.get(v.id) ?? [])],
    tests: testsPorId.get(p.id) ?? [],
    padre: p.padre_id && porId.get(p.padre_id) ? { id: p.padre_id, codigo: porId.get(p.padre_id)!.codigo, nombre: porId.get(p.padre_id)!.nombre, repartoPendiente: repartoPendiente.has(p.padre_id) } : null,
    repartoPendiente: repartoPendiente.has(p.id),
    opciones: (p.opciones ?? null) as Record<string, string> | null,
    opcionesVariantes: (p.opciones_variantes ?? []) as { nombre: string; valores: string[] }[],
    variantes: (variantesPorPadre.get(p.id) ?? []).sort((a, b) => compararOpciones(Object.values(a.opciones ?? {}).join(" / "), Object.values(b.opciones ?? {}).join(" / ")) || a.codigo.localeCompare(b.codigo, "es", { numeric: true })),
    stockDropi: stockDropiDe(p.id),
    wms: wmsDe(p.id, p.tipo, p.clase),
    wmsVariantes: wmsDeVariantes(p.id),
  }));

  // Un compuesto se arma con productos simples y variantes, nunca con un producto que tiene variantes (no lleva stock:
  // al vender el compuesto se descuenta la variante elegida).
  const opcionesSimples = lista
    .filter((p) => p.tipo === "simple" && !variantesPorPadre.has(p.id))
    .sort((a, b) => a.codigo.localeCompare(b.codigo, "es", { numeric: true }))
    .map((p) => ({ id: p.id, codigo: p.codigo, nombre: p.nombre, estado: p.clase, numero: numeroPorId.get(p.id) ?? null, foto: fotoPorId.get(p.id) ?? null }));

  return { filas, opcionesSimples, referenciasTest };
}
