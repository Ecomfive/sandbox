import Link from "next/link";
import { Columnas, Leyenda, Pila } from "@/components/desempeno/graficas";
import { Cambio, Cifras, Tabla, Tarjeta } from "@/components/desempeno/piezas";
import type { Tono } from "@/components/desempeno/tonos";
import { AvisoConexion, BarraTienda, FaltaMigracionTienda, SinTiendas, rutaCon } from "@/components/tienda/barra-tienda";
import { anilloFoco } from "@/components/ui/field";
import { EncabezadoPagina } from "@/components/ui/encabezado-pagina";
import { EstadoVacio } from "@/components/ui/estado-vacio";
import { Pagina } from "@/components/ui/pagina";
import { requirePanel } from "@/lib/auth";
import { veCostosDeTienda } from "@/lib/permisos/costos-tienda";
import { formatearMoneda } from "@/lib/formato";
import { getPaisActual } from "@/lib/pais";
import { createServiceClient } from "@/lib/supabase/server";
import { cargarVariantes, periodoElegido, sinConfirmarDesde } from "@/lib/tienda/datos";
import { tiendasDeLaPersona } from "@/lib/tienda/acceso";
import { after } from "next/server";
import { pedidosDeTiendas } from "@/lib/tienda/datos-finanzas";
import { revisarSiHaceFalta } from "@/lib/tienda/conectar-shopify";
import { vendidosDeFinanzas } from "@/lib/tienda/ordenes-finanzas";
import { NOMBRE_FUENTE_COSTO, costosDeProductos, type CostoProducto } from "@/lib/tienda/costos";
import { parametrosPeriodo } from "@/lib/tienda/rango";
import { diaPanama, productosVendidos, resumirPedidos, type EstadoPedido, type LineaVendida } from "@/lib/tienda/resumen";
import { juntarDias, resumirTienda, type ResumenTienda } from "@/lib/tienda/tablero-tiendas";
import { DetalleDesplegable } from "./detalle-desplegable";

export const metadata = { title: "Dashboard de tienda" };

export const dynamic = "force-dynamic";

/** Cómo terminan los pedidos, de lo mejor a lo peor, en los pasos de un solo tono. */
const ESTADOS: { id: EstadoPedido; etiqueta: string; tono: Tono }[] = [
  { id: "entregado", etiqueta: "Entregado", tono: "fuerte" },
  { id: "en_camino", etiqueta: "En camino", tono: "medio" },
  { id: "confirmado", etiqueta: "Confirmado", tono: "suave" },
  { id: "nuevo", etiqueta: "Por confirmar", tono: "claro" },
  { id: "devuelto", etiqueta: "Devuelto", tono: "gris" },
  { id: "cancelado", etiqueta: "Cancelado", tono: "linea" },
];

/**
 * Gestión de tienda › Dashboard (3 nov 2026): cómo van las tiendas del país en el periodo, frente al periodo anterior, como los dashboards de operación
 * y financiero de Mi Reto Digital: operación (pedidos, confirmación, entrega, cancelación, devolución), dinero contra entrega (facturado, recaudado,
 * por recaudar, devuelto, ticket), pedidos por día, avisos y lo vendido por producto nuestro.
 * Desde el 1 ene 2027 (pedido de Hernán; prototipo aprobado) es el único tablero de tiendas: «Todas las tiendas» trae también la comparación que estaba en
 * «Tablero de tiendas» (`/tienda-tablero`, que ahora trae aquí). La comparación la ve quien tiene el módulo `tienda-tablero` y nunca una persona con tiendas limitadas.
 */
export default async function DashboardTiendaPage({ searchParams }: { searchParams: Promise<{ [k: string]: string | string[] | undefined }> }) {
  const usuario = await requirePanel("/tienda-dashboard", "tienda-dashboard");
  const sp = await searchParams;
  const supabase = createServiceClient();
  const pais = await getPaisActual(supabase);
  // Solo las tiendas de la persona (17 nov 2026: quien tiene tiendas limitadas, como la gente de Nuvo, ve solo las suyas y nunca «Todas»).
  const { tiendas, tienda, limitado, faltaMigracion } = await tiendasDeLaPersona(supabase, pais.id, sp.tienda);
  // Quien solo tiene «Comparar tiendas» no veía costos en el tablero anterior: aquí tampoco.
  const sinCostos = limitado || !veCostosDeTienda(usuario) || !usuario.modulos.includes("tienda-dashboard");
  const eleccion = periodoElegido(sp);
  const miradas = tienda ? [tienda] : tiendas;
  // La revisión de Shopify (por si se perdió algún aviso), después de mostrar la página y como mucho cada 10 minutos.
  // Solo la tienda que se mira (14 nov 2026: «si abro Kenku, que se actualice Kenku»); con «Todas», todas.
  after(() => revisarSiHaceFalta(createServiceClient(), miradas));
  const ids = miradas.map((t) => t.id);
  // Las tiendas sin conectar se ven con las órdenes de Finanzas (11 nov 2026); si todo sale de ahí, los periodos terminan en su último día.
  const [{ pedidos: todos, lineasFinanzas, fuente, referencia, periodo }, variantes] = await Promise.all([
    // Liviano (18 nov 2026): el Dashboard no muestra la foto ni el historial de cada cliente.
    pedidosDeTiendas(supabase, miradas, pais.codigo, eleccion, { comparar: true, liviano: true }),
    cargarVariantes(supabase, ids),
  ]);
  const { desde, hasta } = periodo;
  const actuales = todos.filter((p) => diaPanama(p.creado) >= desde && diaPanama(p.creado) <= hasta);
  const anteriores = todos.filter((p) => diaPanama(p.creado) < desde);
  const r = resumirPedidos(actuales);
  const a = resumirPedidos(anteriores);

  // Las líneas de los pedidos del periodo, para lo vendido por producto (de a 200 pedidos por consulta).
  const estadoDe = new Map(actuales.map((p) => [p.id, p.estado]));
  const lineas: LineaVendida[] = [];
  const deShopify = actuales.filter((p) => !fuente.unidadDe.has(p.tiendaId));
  for (let i = 0; i < deShopify.length; i += 200) {
    const { data } = await supabase
      .from("tienda_pedido_lineas")
      .select("pedido_id, shopify_variante_id, titulo, cantidad, precio")
      .in(
        "pedido_id",
        deShopify.slice(i, i + 200).map((p) => p.id),
      );
    for (const l of data ?? [])
      lineas.push({ pedidoId: l.pedido_id, shopifyVarianteId: l.shopify_variante_id === null ? null : Number(l.shopify_variante_id), titulo: l.titulo, cantidad: Number(l.cantidad), precio: Number(l.precio), estado: estadoDe.get(l.pedido_id) ?? "nuevo" });
  }
  const vinculos = new Map(variantes.flatMap((v) => (v.noFisico ? [[v.shopifyVarianteId, "no_fisico" as const] as const] : v.skuMaestroId ? [[v.shopifyVarianteId, v.skuMaestroId] as const] : [])));
  const pedidoFinanzas = new Map(actuales.filter((p) => fuente.unidadDe.has(p.tiendaId)).map((p) => [p.id, { estado: p.estado, total: p.total }]));
  const vendidos: (ReturnType<typeof productosVendidos>[number] & { titulo?: string })[] = [
    ...productosVendidos(lineas, new Map(vinculos)),
    ...vendidosDeFinanzas(lineasFinanzas, pedidoFinanzas),
  ].sort((x, y) => y.ingreso - x.ingreso);
  const skuIds = vendidos.map((v) => v.skuId).filter((x): x is string => !!x);
  const [{ data: skus }, costos] = await Promise.all([
    skuIds.length ? supabase.from("skus_maestros").select("id, codigo, nombre").in("id", skuIds) : Promise.resolve({ data: [] as { id: string; codigo: string; nombre: string }[] }),
    // El costo de cada producto en el país (el costo promedio de compra del producto: del país o, si no hay, de todos), para el margen (12 nov 2026).
    // La gente de una tienda cliente (tiendas limitadas) no ve el costo ni el margen (17 nov 2026).
    sinCostos ? Promise.resolve(new Map<string, CostoProducto>()) : costosDeProductos(supabase, skuIds, pais.id),
  ]);
  const skuDe = new Map((skus ?? []).map((s) => [s.id as string, s as { codigo: string; nombre: string }]));

  // Cada tienda del mismo periodo (las cifras de arriba son su suma). Con «Todo», las gráficas empiezan en el primer día con pedidos.
  const primerDia = todos.reduce<string | null>((m, p) => {
    const d = diaPanama(p.creado);
    return d >= desde && d <= hasta && (m === null || d < m) ? d : m;
  }, null);
  const resumenes: ResumenTienda[] = miradas.map((t) => resumirTienda({ id: t.id, nombre: t.nombre }, todos.filter((p) => p.tiendaId === t.id), desde, hasta, primerDia ?? desde));
  const conPedidos = resumenes.filter((t) => t.actual.pedidos > 0);
  const graficas = conPedidos.map((t) => ({ t, ...juntarDias(t.dias) }));
  const maximo = Math.max(1, ...graficas.flatMap((g) => g.puntos.map((x) => x.pedidos)));
  const comparar = !tienda && !limitado && tiendas.length > 1 && usuario.modulos.includes("tienda-tablero");
  const deFechas = parametrosPeriodo(periodo.id === "rango" ? { tipo: "rango", desde: periodo.desde, hasta: periodo.hasta } : { tipo: "atajo", id: periodo.id });
  const dinero = (n: number | null) => (n === null ? "—" : formatearMoneda(n, pais.codigo));
  const pct = (n: number | null) => (n === null ? "—" : `${n.toLocaleString("es-PA")} %`);
  const entero = (n: number) => n.toLocaleString("es-PA");
  const sinVincular = variantes.filter((v) => !v.skuMaestroId && !v.noFisico && v.activa).length;
  // Con una foto de Finanzas, «hace más de un día» se cuenta desde el cierre de su último día, no desde hoy.
  const soloFinanzas = miradas.every((t) => fuente.unidadDe.has(t.id) && t.estado !== "conectada");
  const viejosSinConfirmar = sinConfirmarDesde(actuales, 24, soloFinanzas ? referencia.getTime() + 7 * 3_600_000 : Date.now());
  const frente = `frente a los ${periodo.dias} días anteriores`;
  const enlace = `rounded text-primario underline underline-offset-2 ${anilloFoco}`;

  return (
    <Pagina ancho="ancha" className="flex flex-col gap-3.5">
      <EncabezadoPagina titulo="Dashboard de tienda" oculto>
        Cómo van las tiendas de {pais.nombre} en el periodo, frente al periodo anterior.
      </EncabezadoPagina>
      {faltaMigracion ? (
        <FaltaMigracionTienda />
      ) : !tiendas.length ? (
        <SinTiendas pais={pais.nombre} />
      ) : (
        <>
          <BarraTienda ruta="/tienda-dashboard" tiendas={tiendas} tiendaId={tienda?.id ?? null} periodo={periodo} sinTodas={limitado} />
          <AvisoConexion tiendas={miradas} finanzas={fuente} />
          <Cifras
            cifras={[
              { titulo: "Pedidos", valor: entero(r.pedidos), detalle: <><Cambio actual={r.pedidos} antes={a.pedidos} /> {frente}{r.unidadesPorPedido !== null && ` · ${r.unidadesPorPedido.toLocaleString("es-PA")} unidades por pedido`}</> },
              { titulo: "Facturado", valor: dinero(r.facturado), detalle: <><Cambio actual={r.facturado} antes={a.facturado} /> sin cancelados · ticket de {dinero(r.ticketPromedio)}</> },
              { titulo: "Recaudado", valor: dinero(r.recaudado), detalle: "entregado y cobrado" },
              { titulo: "Por recaudar", valor: dinero(r.porRecaudar), detalle: "en camino, contra entrega" },
              {
                titulo: "Confirmación",
                valor: pct(r.confirmacion),
                detalle: viejosSinConfirmar ? (
                  <Link href="/tienda-pedidos" className={enlace}>
                    {entero(viejosSinConfirmar)} {viejosSinConfirmar === 1 ? "espera" : "esperan"} hace más de 24 horas
                  </Link>
                ) : (
                  "de los pedidos"
                ),
              },
              { titulo: "Entrega", valor: pct(r.entrega), detalle: "de lo que salió" },
              { titulo: "Cancelación", valor: pct(r.cancelacion), detalle: a.cancelacion === null ? "de los pedidos" : `antes, ${pct(a.cancelacion)}` },
              { titulo: "Devuelto", valor: dinero(r.devueltoMonto), detalle: r.devolucion === null ? "no se cobró" : `no se cobró · ${pct(r.devolucion)} de los pedidos` },
            ]}
          />
          {comparar && (
            <Tarjeta titulo="Comparar tiendas" nota="Pulsa una tienda para verla sola" sinMargen>
              <Tabla
                etiqueta="Comparar tiendas"
                vacio="Sin tiendas que comparar."
                columnas={[{ titulo: "Tienda" }, { titulo: "Pedidos", derecha: true }, { titulo: "Cambio", derecha: true }, { titulo: "Facturado", derecha: true }, { titulo: "Ticket", derecha: true }, { titulo: "Confirmación", derecha: true }, { titulo: "Entrega", derecha: true }, { titulo: "Cancelación", derecha: true }, { titulo: "Por confirmar", derecha: true }]}
                filas={[...resumenes]
                  .sort((x, y) => y.actual.facturado - x.actual.facturado)
                  .map((t) => ({
                    clave: t.id,
                    celdas: [
                      <Link key="t" href={rutaCon("/tienda-dashboard", { ...deFechas, tienda: t.id })} className={`inline-flex min-h-8 items-center ${enlace} font-semibold no-underline hover:underline`}>
                        {t.nombre}
                      </Link>,
                      entero(t.actual.pedidos),
                      <Cambio key="c" actual={t.actual.pedidos} antes={t.anterior.pedidos} />,
                      dinero(t.actual.facturado),
                      dinero(t.actual.ticketPromedio),
                      pct(t.actual.confirmacion),
                      pct(t.actual.entrega),
                      pct(t.actual.cancelacion),
                      entero(t.porConfirmar),
                    ],
                  }))}
              />
            </Tarjeta>
          )}
          {!conPedidos.length ? (
            <div className="rounded-[10px] border border-border bg-card">
              <EstadoVacio mensaje="Sin pedidos en el periodo." />
            </div>
          ) : (
            <>
              <Tarjeta titulo="Cómo terminan los pedidos" nota={`De cada 100 pedidos, ${periodo.etiqueta.toLowerCase()}`}>
                <div className="flex flex-col gap-2.5">
                  {conPedidos.map((t) => (
                    <div key={t.id}>
                      <div className="mb-1 text-[13px]">{t.nombre}</div>
                      <Pila
                        etiqueta={`Estados de ${t.nombre}`}
                        partes={ESTADOS.map((e) => {
                          const n = t.actual.porEstado[e.id];
                          return { etiqueta: e.etiqueta, valor: n, tono: e.tono, texto: `${t.nombre}, ${e.etiqueta.toLowerCase()}: ${entero(n)} (${Math.round((n / t.actual.pedidos) * 100)} %)` };
                        })}
                      />
                    </div>
                  ))}
                </div>
                <Leyenda partes={ESTADOS} />
              </Tarjeta>
              <Tarjeta titulo={`Pedidos por ${graficas[0].paso}`} nota={graficas.length > 1 ? "Misma escala en todas" : undefined}>
                <div className="grid grid-cols-[repeat(auto-fit,minmax(230px,1fr))] gap-5">
                  {graficas.map(({ t, puntos }) => (
                    <div key={t.id} className="min-w-0">
                      <b className="text-[13px] font-semibold">{t.nombre}</b>
                      <Columnas
                        alto={graficas.length > 1 ? 90 : 150}
                        maximo={maximo}
                        etiqueta={`Pedidos de ${t.nombre}`}
                        datos={puntos.map((x) => ({ valores: [x.pedidos], texto: `${t.nombre}, ${x.etiqueta}: ${entero(x.pedidos)} ${x.pedidos === 1 ? "pedido" : "pedidos"}` }))}
                        eje={[puntos[0].corta, puntos.at(-1)!.corta]}
                      />
                    </div>
                  ))}
                </div>
              </Tarjeta>
            </>
          )}

          <section aria-labelledby="t-vend" className="flex flex-col gap-3">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <h2 id="t-vend" className="m-0 text-sm font-semibold">
                Productos vendidos
              </h2>
              {sinVincular > 0 && (
                <Link href="/tienda-tiendas/productos" className={`text-[13px] ${enlace}`}>
                  {entero(sinVincular)} {sinVincular === 1 ? "variante" : "variantes"} de Shopify sin producto nuestro
                </Link>
              )}
            </div>
            {!vendidos.length ? (
              <div className="rounded-[10px] border border-border bg-card">
                <EstadoVacio mensaje="Lo vendido por producto aparece aquí con los pedidos de la tienda." />
              </div>
            ) : (
              <div className="rounded-[10px] border border-border bg-card">
                <Tabla
                  etiqueta="Productos vendidos"
                  vacio=""
                  columnas={[{ titulo: "Producto nuestro" }, { titulo: "SKU" }, { titulo: "Unidades", derecha: true }, { titulo: "Pedidos", derecha: true }, { titulo: "Ingreso", derecha: true }, { titulo: "% del total", derecha: true }, ...(sinCostos ? [] : [{ titulo: "Costo", derecha: true }, { titulo: "Margen", derecha: true }])]}
                  filas={vendidos.map((v) => {
                    const s = v.skuId ? skuDe.get(v.skuId) : undefined;
                    const c = v.skuId ? costos.get(v.skuId) : undefined;
                    const costo = c ? c.costo * v.unidades : null;
                    return {
                      clave: v.skuId ?? `t:${v.titulo ?? "sin"}`,
                      celdas: [
                        s ? (
                          s.nombre
                        ) : v.titulo ? (
                          <span key="n" className="flex max-w-[34rem] items-baseline gap-1.5" title={v.titulo}>
                            <span className="truncate">{v.titulo}</span>
                            <span className="shrink-0 text-xs text-muted-foreground">· sin vincular</span>
                          </span>
                        ) : (
                          <Link key="n" href="/tienda-tiendas/productos" className="text-warning underline underline-offset-2">
                            Sin vincular
                          </Link>
                        ),
                        <span key="s" className="font-mono text-xs">{s?.codigo ?? "—"}</span>,
                        entero(v.unidades),
                        entero(v.pedidos),
                        dinero(v.ingreso),
                        pct(v.porcentaje),
                        ...(sinCostos
                          ? []
                          : [
                              <span key="c" title={c ? `${dinero(c.costo)} por unidad · ${NOMBRE_FUENTE_COSTO[c.fuente]}` : undefined}>{dinero(costo)}</span>,
                              costo === null ? "—" : `${dinero(v.ingreso - costo)}${v.ingreso > 0 ? ` · ${Math.round(((v.ingreso - costo) / v.ingreso) * 100)} %` : ""}`,
                            ]),
                      ],
                    };
                  })}
                />
              </div>
            )}
          </section>
          {tienda && !limitado && r.pedidos > 0 && ["tienda-pedidos", "tienda-tablero"].some((m) => usuario.modulos.includes(m)) && (
            <DetalleDesplegable key={tienda.id} tienda={{ id: tienda.id, nombre: tienda.nombre }} href={rutaCon("/tienda-pedidos", { ...deFechas, tienda: tienda.id })} />
          )}
        </>
      )}
    </Pagina>
  );
}
