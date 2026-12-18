"use client";

import { MapaComponentes } from "./mapa-componentes";
import { useState, useTransition } from "react";
import Link from "next/link";
import { usePuedeAbrir } from "@/components/modulos-contexto";
import { anilloFoco } from "@/components/ui/field";
import { Seccion } from "@/components/ui/seccion-ficha";
import { Tooltip } from "@/components/ui/tooltip";
import { useToast } from "@/components/ui/toast";
import { Ventana } from "@/components/ui/ventana";
import { Badge } from "@/components/ui/badge";
import { CalendarioIcon, CatalogoIcon, ComprasIcon, EnlaceIcon, EnvioIcon, FlechaAbajoIcon, FlechaArribaIcon, InteligenciaIcon, InventarioIcon, MundoIcon, PapeleraIcon, ProductoIcon, TestIcon, VentasIcon } from "@/lib/nav-icons";
import { DondeSeVende } from "./donde-se-vende";
import { puntosParaDecidir } from "@/lib/producto/para-decidir";
import { CompradoComoProducto } from "./comprado-como";
import { ResultadoTestProducto } from "./test-producto";
import { formatearFecha } from "@/lib/formato";
import { NotasProducto } from "../inventario/notas-producto";
import { InventarioProductoBloque } from "./inventario-producto";
import { SeccionCostoProducto } from "@/components/costos/costo-producto";
import { cambiarClaseProducto, eliminarProducto } from "./actions";
import { CodigoBarrasProducto } from "./codigo-barras-producto";
import { VencimientoProducto } from "./vencimiento-producto";
import { EnvioProductoBloque } from "./envio-producto";
import { VariantesProducto } from "./variantes-producto";
import { ETIQUETA_ASOCIACION, ETIQUETA_CLASE, ETIQUETA_TIPO, numeroProducto, TONO_CLASE, type FilaProducto, type ReferenciasTest } from "./def-producto";
import { FotoProducto } from "./foto-producto";
import { NombreProducto } from "./nombre-producto";
import { SkuCopiable } from "@/components/ui/sku-copiable";
import { SkuProducto } from "./sku-producto";
import { ComprasProducto } from "./compras-producto";
import { VentasDropiProducto } from "./ventas-dropi-producto";
import { ExclusividadProducto } from "./exclusividad-producto";
import { CategoriaProducto } from "./categoria-producto";
import { SelectorClaseProducto } from "./selector-clase";
import { DescontinuadoHeredado, DescontinuadoPorPais } from "./descontinuado-pais";
import { UnirProducto } from "./unir-producto";
import type { ResumenUnion } from "@/lib/wms/unir-productos";
import { plataformasDePais } from "@/lib/plataformas";
import { VentasPlataformasProducto } from "./ventas-plataformas-producto";
import { useCodigoPais } from "@/components/pais-contexto";

function Dato({ etiqueta, children, className = "" }: { etiqueta: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={`flex min-w-0 flex-col gap-0.5 ${className}`}>
      <dt className="text-xs text-muted-foreground">{etiqueta}</dt>
      <dd className="text-sm [overflow-wrap:anywhere]">{children}</dd>
    </div>
  );
}

/** Botón de la cabecera para pasar al producto anterior o siguiente (mismo patrón que `FichaCuenta`). */
function BotonNavegar({ texto, icono: Icono, activo, alHacerClic }: { texto: string; icono: typeof FlechaArribaIcon; activo: boolean; alHacerClic: () => void }) {
  return (
    <Tooltip texto={texto}>
      <button
        type="button"
        aria-label={texto}
        aria-disabled={!activo}
        onClick={() => activo && alHacerClic()}
        className={`flex h-9 w-9 items-center justify-center border border-border bg-card text-foreground ${anilloFoco} !rounded-md ${
          activo ? "hover:bg-muted" : "cursor-default opacity-40"
        }`}
      >
        <Icono className="h-4 w-4" />
      </button>
    </Tooltip>
  );
}

/**
 * Ficha de un producto: el panel a la derecha que se abre al pulsar su fila, con la misma estructura que `FichaCuenta` —
 * cabecera con sus insignias (tipo y clase), flechas de anterior y siguiente, el botón para pasarlo de Test a Físico (o al
 * revés) y los datos en bloques con ícono: el producto, sus componentes si es compuesto, las fichas de Shopify y de Dropi
 * enlazadas, el acceso a su inventario y la actividad al final.
 */
export function FichaProducto({
  producto,
  orden,
  puedeEscribir,
  puedeEliminar,
  puedeUnir,
  referenciasTest,
  alIr,
  alCerrar,
}: {
  /** El producto que se ve; sin él (no abierto) el panel está cerrado. */
  producto: FilaProducto | undefined;
  /** Las claves de los productos en el orden de la tabla. */
  orden: string[];
  /** El producto es igual para todos los países (las notas dan formato a sus fechas por su cuenta). */
  codigoPais: string;
  puedeEscribir: boolean;
  /** Solo un administrador con edición en Producto: elimina el producto de verdad (si nada depende de él) o lo une con un duplicado. */
  puedeEliminar: boolean;
  /** Puede unir este producto con otro duplicado (administrador o con el módulo «Unir productos duplicados»). */
  puedeUnir: boolean;
  /** El promedio de los winners: la marca negra del «Resultado del test». */
  referenciasTest: ReferenciasTest;
  alIr: (id: string) => void;
  alCerrar: () => void;
}) {
  const { mostrarToast } = useToast();
  // El país de la barra: «Ventas por plataforma» lo muestra solo donde hay varias plataformas (Costa Rica).
  const codigoPais = useCodigoPais();
  const puedeVerInventario = usePuedeAbrir("inventario");
  const puedeVerPublicaciones = usePuedeAbrir("publicaciones-dropi");
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  // Sube cada vez que se cambia el estado, para que la línea de tiempo se vuelva a pedir.
  const [version, setVersion] = useState(0);
  const [unirAbierto, setUnirAbierto] = useState(false);
  // El estado recién cambiado (8 nov 2026): la ficha abierta encima de otro módulo (Gestión de IDs, Compras…) no recibe la fila nueva del servidor,
  // y seguía mostrando el estado de antes aunque ya estuviera guardado («no se deja cambiar»). Vale solo para el producto en que se cambió.
  const [claseCambiada, setClaseCambiada] = useState<{ id: string; clase: string } | null>(null);
  const clase = producto ? (claseCambiada?.id === producto.id ? claseCambiada.clase : producto.clase) : "";

  const indice = producto ? orden.indexOf(producto.id) : -1;
  const anterior = indice > 0 ? orden[indice - 1] : null;
  const siguiente = indice >= 0 && indice < orden.length - 1 ? orden[indice + 1] : null;

  function irA(id: string) {
    if (pending) return;
    setError(null);
    alIr(id);
  }

  function cambiarClase(nueva: string) {
    if (!producto) return;
    setError(null);
    startTransition(async () => {
      const r = await cambiarClaseProducto(producto.id, nueva);
      if (r.error) setError(r.error);
      else {
        setClaseCambiada({ id: producto.id, clase: nueva });
        mostrarToast(
          r.compra
            ? `Estado: Activo. Se creó su orden de compra OC-${String(r.compra.numero).padStart(4, "0")}${r.compra.codigo ? ` · ${r.compra.codigo}` : ""} (${r.compra.pais}) en Cotizar`
            : `Estado: ${ETIQUETA_CLASE[nueva]}`,
        );
        setVersion((v) => v + 1);
      }
    });
  }

  function eliminar() {
    if (!producto) return;
    if (!confirm(`¿Eliminar el producto ${producto.codigo}? No se puede deshacer.`)) return;
    setError(null);
    startTransition(async () => {
      const r = await eliminarProducto(producto.id).catch(() => ({ error: "No se pudo eliminar. Inténtalo de nuevo." }));
      if (r.error) setError(r.error);
      else {
        mostrarToast("Producto eliminado");
        alCerrar();
      }
    });
  }

  // Unir con un duplicado: el más viejo se queda. Si el abierto era el que se eliminó, la ficha ya no tiene a qué volver y se cierra.
  function alUnido(r: ResumenUnion) {
    setUnirAbierto(false);
    mostrarToast(`Productos unidos: queda ${r.conservar.codigo}`);
    setVersion((v) => v + 1);
    if (producto && r.eliminar.id === producto.id) alCerrar();
  }

  // Una variante o un producto con variantes no se une con otro: la base se negaría.
  // Desde el 23 nov 2026 (migración 0355) también los productos con variantes: sus variantes se unen con las del otro o pasan como nuevas.
  const sePuedeUnir = !!producto && puedeUnir && !producto.padre;
  const esTest = clase === "test";
  // La marca «ya se compra como» recién puesta o quitada, mientras llega la fila nueva del servidor (vale solo para ese producto).
  const [comoCambiado, setComoCambiado] = useState<{ id: string; como: FilaProducto["compradoComo"] } | null>(null);
  const compradoComo = producto ? (comoCambiado?.id === producto.id ? comoCambiado.como : producto.compradoComo) ?? null : null;
  // En un winner sin comprar lo primero es decidir el pedido: «Dónde se vende» va arriba (17 dic 2026, pedido de Hernán); en los demás, abajo.
  const vendeArriba = !!producto && puntosParaDecidir({ ...producto, compradoComo }).includes("winner_sin_comprar");
  const dondeSeVende = producto && producto.tipo !== "combo" && (
    <div className={`p-5 ${vendeArriba ? "border-b" : "border-t"} border-border`}>
      <Seccion icono={InteligenciaIcon} titulo="Dónde se vende">
        <DondeSeVende key={producto.id} skuId={producto.id} puedeEscribir={puedeEscribir} />
      </Seccion>
    </div>
  );
  return (
    <Ventana
      abierto={!!producto}
      alCerrar={alCerrar}
      lado="centro"
      ancho="xl"
      titulo={
        producto && (
          <>
            <span className="text-lg font-semibold">{producto.nombre}</span>
            {producto.numero !== null && <span className="text-sm font-medium text-muted-foreground tabular-nums">{numeroProducto(producto.numero)}</span>}
            <SkuCopiable codigo={producto.codigo} className="text-sm font-medium text-muted-foreground" />
            <Badge tone="neutral">{ETIQUETA_TIPO[producto.tipo] ?? producto.tipo}</Badge>
            <Badge tone={TONO_CLASE[clase]}>{ETIQUETA_CLASE[clase] ?? clase}</Badge>
          </>
        )
      }
      navegacion={
        <>
          {/* La fecha de creación arriba a la derecha, como en una tarea de ClickUp. */}
          {/* Eliminar arriba, a la mano (solo administradores, y solo si nada depende del producto). */}
          {producto && sePuedeUnir && (
            <button
              type="button"
              disabled={pending}
              onClick={() => setUnirAbierto(true)}
              className={`mr-1 inline-flex h-9 items-center gap-1.5 rounded-md border border-border-control bg-card px-2.5 text-xs font-medium hover:bg-muted disabled:opacity-50 ${anilloFoco}`}
            >
              <EnlaceIcon aria-hidden="true" className="h-3.5 w-3.5" />
              Unir con otro
            </button>
          )}
          {producto && sePuedeUnir && unirAbierto && <UnirProducto producto={producto} alCerrar={() => setUnirAbierto(false)} alUnido={alUnido} />}
          {producto && puedeEliminar && (
            <button
              type="button"
              disabled={pending}
              onClick={eliminar}
              className={`mr-1 inline-flex h-9 items-center gap-1.5 rounded-md border border-destructive/40 px-2.5 text-xs font-medium text-destructive hover:bg-destructive-soft disabled:opacity-50 ${anilloFoco}`}
            >
              <PapeleraIcon aria-hidden="true" className="h-3.5 w-3.5" />
              {pending ? "Eliminando..." : "Eliminar"}
            </button>
          )}
          {producto && (
            <span className="mr-2 hidden items-center gap-1.5 text-xs whitespace-nowrap text-muted-foreground sm:inline-flex">
              <CalendarioIcon aria-hidden="true" className="h-3.5 w-3.5" />
              Creado el {formatearFecha(producto.creado)}
            </span>
          )}
          <BotonNavegar texto="Producto anterior" icono={FlechaArribaIcon} activo={!!anterior && !pending} alHacerClic={() => anterior && irA(anterior)} />
          <BotonNavegar texto="Producto siguiente" icono={FlechaAbajoIcon} activo={!!siguiente && !pending} alHacerClic={() => siguiente && irA(siguiente)} />
        </>
      }
    >
      {producto && (
        // Los bloques en dos columnas que se llenan cada una por su lado (sin huecos), en el orden pedido por Alcides (24 oct 2026):
        // a la izquierda lo del producto (Producto, Código de barras, Inventario, Asociaciones, Envío, Variantes o Componentes,
        // Vencimiento); a la derecha lo comercial (Ventas en Dropi, Compras, Resultado del test). «Dónde se vende» va a todo el ancho:
        // arriba en un winner sin comprar y debajo en los demás; al final, la actividad. En pantallas angostas, una sola columna.
        <div className="@container min-h-0 flex-1 overflow-y-auto">
          <ExclusividadProducto key={`exclusividad-${producto.id}`} skuId={producto.id} />
          {(vendeArriba || compradoComo) && (
            <CompradoComoProducto
              key={`como-${producto.id}`}
              skuId={producto.id}
              actual={compradoComo}
              puedeEscribir={puedeEscribir}
              alCambiar={(como) => setComoCambiado({ id: producto.id, como })}
            />
          )}
          {vendeArriba && dondeSeVende}
          <div className="grid grid-cols-1 gap-x-10 p-5 @3xl:grid-cols-2">
            <div className="flex min-w-0 flex-col divide-y divide-border">
            <Seccion icono={CatalogoIcon} titulo="Producto">
              {/* La foto al lado de los datos; el nombre a lo ancho y SKU, Tipo, Estado y Categoría de a dos. */}
              <div className="flex items-start gap-4">
              <FotoProducto key={producto.id} id={producto.id} nombre={producto.nombre} foto={producto.foto} puedeEscribir={puedeEscribir} />
              <dl className="grid min-w-0 flex-1 grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                <Dato etiqueta="Nombre" className="sm:col-span-2">
                  <NombreProducto key={`${producto.id}-${producto.nombre}`} id={producto.id} nombre={producto.nombre} puedeEscribir={puedeEscribir} />
                </Dato>
                <Dato etiqueta="SKU">
                  <SkuProducto key={`${producto.id}-${producto.codigo}`} id={producto.id} codigo={producto.codigo} puedeEscribir={puedeEscribir} />
                </Dato>
                <Dato etiqueta="Tipo">{ETIQUETA_TIPO[producto.tipo] ?? producto.tipo}</Dato>
                <Dato etiqueta="Estado">
                  {puedeEscribir ? (
                    <SelectorClaseProducto clase={clase} deshabilitado={pending} alCambiar={cambiarClase} />
                  ) : (
                    (ETIQUETA_CLASE[clase] ?? clase)
                  )}
                  {error && (
                    <span role="alert" className="mt-1 block text-xs text-destructive">
                      {error}
                    </span>
                  )}
                </Dato>
                <Dato etiqueta="Categoría">
                  <CategoriaProducto key={`${producto.id}-${producto.categoria?.id ?? ""}-${producto.categoria?.revisar ?? ""}`} id={producto.id} categoria={producto.categoria} puedeEscribir={puedeEscribir} />
                </Dato>
              </dl>
              </div>
            </Seccion>
            <Seccion icono={CatalogoIcon} titulo="Código de barras">
              <CodigoBarrasProducto
                key={producto.id}
                id={producto.id}
                codigoBarras={producto.codigoBarras}
                origen={producto.codigoBarrasOrigen}
                nombre={producto.nombre}
                sku={producto.codigo}
                puedeEscribir={puedeEscribir}
              />
            </Seccion>
            <Seccion icono={InventarioIcon} titulo="Inventario">
              {esTest ? (
                <p className="text-sm text-muted-foreground">Producto de prueba: no tiene stock hasta que se pase a Activo.</p>
              ) : producto.variantes.length > 0 ? (
                <p className="text-sm text-muted-foreground">El stock se lleva en cada variante (ábrelas desde Variantes).</p>
              ) : (
                <InventarioProductoBloque key={producto.id} id={producto.id} puedeVerInventario={puedeVerInventario} />
              )}
            </Seccion>
            {/* Costos de producto (0992): el costo de la hoja de Finanzas, solo para ver; las compras que llegan entran solas. */}
            {!esTest && <SeccionCostoProducto skuId={producto.id} />}
            <Seccion icono={ProductoIcon} titulo="Asociaciones">
              {/* Sus publicaciones de Dropi como proveedor (Gestión de IDs Dropi): cómo se llama allá, en qué país y con qué ID. */}
              {producto.nombresDropi.length > 0 && (
                <div className="flex flex-col gap-1.5">
                  <h4 className="m-0 text-xs font-medium text-muted-foreground">Publicaciones en Dropi</h4>
                  <ul className="m-0 grid list-none grid-cols-1 gap-x-6 gap-y-2 p-0 text-sm sm:grid-cols-2">
                    {producto.nombresDropi.map((n, i) => (
                      <li key={`${n.id}-${i}`} className="flex min-w-0 flex-col">
                        {puedeVerPublicaciones ? (
                          <Link href={`/publicaciones-dropi?abrir=${n.id}`} className={`w-fit rounded font-medium underline-offset-2 hover:underline ${anilloFoco}`}>
                            {n.nombre}
                          </Link>
                        ) : (
                          <span className="font-medium">{n.nombre}</span>
                        )}
                        <span className="text-xs text-muted-foreground">
                          {n.pais}
                          {n.dropiId ? ` · ID ${n.dropiId}` : ""}
                          {n.archivada ? " · archivada" : ""}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {producto.nombresDropi.length > 0 && producto.asociaciones.length > 0 && <h4 className="m-0 mt-1 text-xs font-medium text-muted-foreground">Otras fichas</h4>}
              {producto.asociaciones.length === 0 && producto.nombresDropi.length > 0 ? null : producto.asociaciones.length === 0 ? (
                <p className="text-sm text-muted-foreground">Sin fichas enlazadas.</p>
              ) : (
                <ul className="m-0 flex list-none flex-col gap-2 p-0 text-sm">
                  {producto.asociaciones.map((a, i) => (
                    <li key={`${a.tipo}-${i}`} className="flex flex-col">
                      {a.href ? (
                        <Link href={a.href} className="font-medium underline-offset-2 hover:underline">
                          {a.nombre}
                        </Link>
                      ) : (
                        <span className="font-medium">{a.nombre}</span>
                      )}
                      <span className="text-xs text-muted-foreground">
                        {ETIQUETA_ASOCIACION[a.tipo]} · {a.detalle}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              {puedeEscribir && (
                <Link
                  href={`/wms-productos/nuevo?sku_maestro=${producto.id}`}
                  className={`mt-2 inline-flex w-fit items-center rounded-md border border-border bg-card px-3 py-1.5 text-xs font-medium hover:bg-accent ${anilloFoco}`}
                >
                  Crear ficha Shopify
                </Link>
              )}
            </Seccion>
            <Seccion icono={EnvioIcon} titulo="Envío">
              <EnvioProductoBloque key={producto.id} id={producto.id} envio={producto.envio} puedeEscribir={puedeEscribir} />
            </Seccion>
            {producto.tipo !== "combo" && (
              <Seccion icono={ProductoIcon} titulo="Variantes">
                <VariantesProducto key={producto.id} producto={producto} puedeEscribir={puedeEscribir} alAbrir={irA} />
              </Seccion>
            )}
            {producto.tipo === "combo" && (
              <Seccion icono={ProductoIcon} titulo="Componentes">
                {producto.listaComponentes.length ? (
                  <MapaComponentes componentes={producto.listaComponentes} nombre={producto.nombre} />
                ) : (
                  <p className="text-sm text-muted-foreground">Sin componentes.</p>
                )}
              </Seccion>
            )}
            {producto.tipo !== "combo" && (
              <Seccion icono={CalendarioIcon} titulo="Vencimiento">
                <VencimientoProducto
                  key={producto.id}
                  id={producto.id}
                  maneja={producto.manejaVencimiento}
                  diasAviso={producto.diasAvisoVencimiento}
                  puedeEscribir={puedeEscribir}
                />
              </Seccion>
            )}
            {/* Descontinuado solo en algunos países (migración 0211), en su propia sección (5 nov 2026, pedido de Alcides: junto al estado se
                veía cortado), al final de la columna, debajo de Vencimiento: se usa poco. Con el estado «Descontinuado» ya vale para todos, y un compuesto no se compra: no sale. */}
            {clase !== "descontinuado" && producto.tipo !== "combo" && (
              <Seccion icono={MundoIcon} titulo="Descontinuado por país">
                <DescontinuadoPorPais key={`desc-${producto.id}`} skuId={producto.id} puedeEscribir={puedeEscribir} />
              </Seccion>
            )}
            {/* Un pack o combo hereda el descontinuado de sus simples en cada país (8 nov 2026): solo se ve si alguno lo está. */}
            {clase !== "descontinuado" && producto.tipo === "combo" && <DescontinuadoHeredado key={`heredado-${producto.id}`} skuId={producto.id} />}
            </div>
            <div className="flex min-w-0 flex-col divide-y divide-border border-t border-border pt-5 @3xl:border-t-0 @3xl:pt-0">
            {/* Ventas por plataforma (12 nov 2026, pedido de Hernán): en el país de la barra, si tiene varias plataformas. */}
            {plataformasDePais(codigoPais).length > 1 && (
              <Seccion icono={VentasIcon} titulo="Ventas globales del país">
                <VentasPlataformasProducto key={`${producto.id}-${codigoPais}`} id={producto.id} pais={codigoPais} />
              </Seccion>
            )}
            {producto.nombresDropi.length > 0 && (
              <Seccion icono={VentasIcon} titulo="Ventas en Dropi">
                <VentasDropiProducto key={producto.id} id={producto.id} />
              </Seccion>
            )}
            {producto.tipo !== "combo" && (
              <Seccion icono={ComprasIcon} titulo="Compras">
                <ComprasProducto key={producto.id} id={producto.id} />
              </Seccion>
            )}
            {/* Si salió de Test productos: cómo le fue, con las mismas barras de su ficha allá. */}
            {producto.tests.length > 0 && (
              <Seccion icono={TestIcon} titulo="Resultado del test">
                <ResultadoTestProducto producto={producto} referencias={referenciasTest} />
              </Seccion>
            )}
            </div>
          </div>
          {/* Quién lo vende ya en cada país y plataforma, para decidir si se pide y cuánto (17 dic 2026, pedido de Hernán): a todo el
              ancho, porque son seis países. Reemplaza a «Competencia en Dropi», cuya comparación sigue dentro de cada país. */}
          {!vendeArriba && dondeSeVende}
          <section aria-label="Actividad del producto" className="border-t border-border bg-muted/30">
          {/* Notas con fotos y videos reales del producto, y debajo sus cambios: las mismas que en la ficha del inventario (7 nov 2026, pedido de Hernán). */}
          <div className="p-5">
            <NotasProducto key={producto.id} id={producto.id} puedeComentar={puedeEscribir} version={version} />
          </div>
          </section>
        </div>
      )}
    </Ventana>
  );
}

