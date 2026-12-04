"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { BloqueCompetencia, FotoAmpliable } from "@/components/competencia/piezas-competencia";
import { CodigosProducto } from "@/components/ui/codigos-producto";
import { usePuedeAbrir } from "@/components/modulos-contexto";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { labelClassSm } from "@/components/ui/field";
import { Seccion } from "@/components/ui/seccion-ficha";
import { CampoSkuMaestro, type OpcionSkuMaestro } from "@/components/ui/selector-sku-maestro";
import { SkuCopiable } from "@/components/ui/sku-copiable";
import { useToast } from "@/components/ui/toast";
import { Ventana } from "@/components/ui/ventana";
import { formatearFechaHora } from "@/lib/formato";
import { ComprasIcon, DroplatamIcon, DropshipperIcon, InteligenciaIcon, InventarioIcon, MargenIcon, ProductoIcon, VentasIcon } from "@/lib/nav-icons";
import { formatoEnDolares, formatoMonto, type MonedaPublicaciones } from "@/lib/publicaciones/moneda";
import { MARGEN_BAJO } from "@/lib/publicaciones/publicacion";
import { ETIQUETA_SUGERENCIA, type TipoSugerencia } from "@/lib/publicaciones/vincular";
import { ComprasProducto } from "../producto/compras-producto";
import { EnCaminoProducto } from "../producto/en-camino-producto";
import { FichaProductoEmbebida } from "../producto/ficha-producto-embebida";
import { AvisoEnCamino } from "../publicaciones-dropi/ventas-publicacion";
import { vincularPublicacionDroplatam } from "./actions";
import type { FilaPublicacionDroplatam, ProductoDroplatam } from "./def-publicaciones-droplatam";
import { InsigniaConectadoDroplatam } from "./insignia-conectado-droplatam";
import { plataformasDePais } from "@/lib/plataformas";
import { VentasPlataformasProducto } from "../producto/ventas-plataformas-producto";

function Producto({ sku }: { sku: ProductoDroplatam }) {
  return (
    <span className="flex min-w-0 items-center gap-2.5">
      <FotoAmpliable url={sku.foto} nombre={sku.codigo} tam="h-10 w-10" />
      <span className="flex min-w-0 flex-col">
        <span className="truncate text-sm font-medium">
          {sku.nombre}
          {sku.tipo === "combo" && " · compuesto"}
        </span>
        <SkuCopiable codigo={sku.codigo} className="font-mono text-xs font-semibold" />
        <CodigosProducto numero={sku.numero} barras={sku.barras} />
      </span>
    </span>
  );
}

function Monto({ valor, moneda }: { valor: number | null; moneda: MonedaPublicaciones }) {
  const usd = formatoEnDolares(valor, moneda);
  return (
    <>
      {formatoMonto(valor, moneda)}
      {usd && <span className="ml-1 text-xs font-normal text-muted-foreground">{usd}</span>}
    </>
  );
}

/** A qué dropshippers están privatizadas sus unidades, lo que vendió cada uno en 30 días y si hay que verificarlo (la regla de Dropi). */
function Privatizaciones({ p }: { p: FilaPublicacionDroplatam }) {
  if (!p.privatizaciones.length) return <p className="m-0 text-sm text-muted-foreground">No está privatizado a ningún dropshipper.</p>;
  const leidas = p.ventas30 !== null;
  return (
    <div className="flex flex-col gap-2">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-xs text-muted-foreground">
            <th className="py-1 pr-3 font-medium">Dropshipper</th>
            <th className="py-1 pr-3 text-right font-medium">Unidades</th>
            <th className="py-1 pr-3 text-right font-medium">Ventas 30 días</th>
            <th className="py-1 font-medium">
              <span className="sr-only">Estado</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {p.privatizaciones.map((x) => (
            <tr key={x.usuario} className="border-t border-border">
              <td className="py-1.5 pr-3">
                <span className="flex flex-col">
                  <span>{x.nombre}</span>
                  {x.correo && <span className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{x.correo}</span>}
                </span>
              </td>
              <td className="py-1.5 pr-3 text-right tabular-nums">{x.stock.toLocaleString("es-PA")}</td>
              <td className="py-1.5 pr-3 text-right tabular-nums">{x.netas30 === null ? "—" : x.netas30.toLocaleString("es-PA")}</td>
              <td className="py-1.5">{x.verificar && <Badge tone="destructive">Verificar con dropshipper</Badge>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="m-0 text-xs text-muted-foreground">
        {leidas ? "Ventas netas de cada dropshipper (pedidas menos canceladas, rechazadas y devueltas) de los últimos 30 días." : "Las ventas de cada dropshipper salen con la próxima lectura de ventas de Droplatam."} Un producto con menos de 30 días
        todavía no se verifica.
      </p>
    </div>
  );
}

function Dato({ etiqueta, children, ayuda }: { etiqueta: string; children: React.ReactNode; ayuda?: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span className={labelClassSm}>{etiqueta}</span>
      <span className="text-sm tabular-nums [overflow-wrap:anywhere]">{children}</span>
      {ayuda && <span className="text-xs text-muted-foreground">{ayuda}</span>}
    </div>
  );
}

/** El producto de esta publicación, o la sugerencia de la lectura con «Vincular» y un buscador para elegir otro. Guarda al instante; como en Dropi y Drop, lo decide una persona. */
function VinculoSkuDroplatam({ p, puedeEscribir, siguiente, alAbrirProducto }: { p: FilaPublicacionDroplatam; puedeEscribir: boolean; siguiente?: () => void; alAbrirProducto: (id: string) => void }) {
  const { mostrarToast } = useToast();
  const puedeAbrirProducto = usePuedeAbrir("producto");
  const [pendiente, empezar] = useTransition();
  const [elegido, setElegido] = useState<OpcionSkuMaestro | null>(null);
  const [cambiando, setCambiando] = useState(false);

  const vincular = (skuId: string | null, despues?: () => void) =>
    empezar(async () => {
      const r = await vincularPublicacionDroplatam(p.id, skuId).catch(() => ({ error: "No se pudo guardar el vínculo." }));
      if ("error" in r) return mostrarToast(r.error, "destructive");
      mostrarToast(skuId ? "Producto vinculado" : "Vínculo quitado");
      setElegido(null);
      setCambiando(false);
      despues?.();
    });

  const buscador = puedeEscribir && (
    <div className="flex flex-wrap items-center gap-2">
      <CampoSkuMaestro valor={elegido?.id ?? null} alCambiar={setElegido} etiquetaAria="Buscar otro producto de Producto" placeholder="Buscar otro producto por SKU o nombre" claseContenedor="min-w-0 flex-1" />
      <Button type="button" variant="secondary" className="!px-3 !py-1.5 text-xs" disabled={!elegido || pendiente} onClick={() => elegido && vincular(elegido.id)}>
        Vincular
      </Button>
    </div>
  );

  if (p.producto && !cambiando)
    return (
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Producto sku={p.producto} />
        <span className="flex gap-1.5">
          {puedeAbrirProducto && (
            <Link
              href={`/producto?abrir=${p.producto.id}`}
              onClick={(e) => {
                if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
                e.preventDefault();
                alAbrirProducto(p.producto!.id);
              }}
              className="rounded-md border border-azul/30 bg-azul-soft px-3 py-1.5 text-xs font-medium text-azul hover:border-azul"
            >
              Abrir en Producto
            </Link>
          )}
          {puedeEscribir && (
            <>
              <Button type="button" variant="secondary" className="!px-3 !py-1.5 text-xs" disabled={pendiente} onClick={() => setCambiando(true)}>
                Cambiar
              </Button>
              <Button type="button" variant="ghost" className="text-xs" disabled={pendiente} onClick={() => vincular(null)}>
                Quitar vínculo
              </Button>
            </>
          )}
        </span>
      </div>
    );

  const tipo = (p.sugerencia ?? "ninguno") as TipoSugerencia;
  return (
    <div className="flex flex-col gap-3">
      {p.sugerido && (
        <div className="flex flex-col gap-2 rounded-lg border border-border bg-muted/50 p-3">
          <p className="text-xs text-muted-foreground">
            {ETIQUETA_SUGERENCIA[tipo] ?? "Sugerido"}: {tipo === "seguro" ? "una publicación de Dropi del país con el mismo nombre, o el mismo nombre en Producto" : "el nombre se parece"}.
          </p>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Producto sku={p.sugerido} />
            {puedeEscribir && (
              <span className="flex gap-1.5">
                <Button type="button" className="!px-3 !py-1.5 text-xs" disabled={pendiente} onClick={() => vincular(p.sugerido!.id)}>
                  Vincular
                </Button>
                {siguiente && (
                  <Button type="button" variant="secondary" className="!px-3 !py-1.5 text-xs" disabled={pendiente} onClick={() => vincular(p.sugerido!.id, siguiente)}>
                    Vincular y siguiente
                  </Button>
                )}
              </span>
            )}
          </div>
        </div>
      )}
      {!p.sugerido && <p className="text-sm text-muted-foreground">{tipo === "varios" ? "Hay varios productos parecidos: búscalo abajo." : "No se encontró un producto parecido en Producto."}</p>}
      {buscador}
      {cambiando && (
        <Button type="button" variant="ghost" className="w-fit text-xs" onClick={() => setCambiando(false)}>
          Cancelar
        </Button>
      )}
    </div>
  );
}

/** La ficha de un producto de Droplatam, con la forma de la de Drop. Los datos no se editan aquí: se leen de Droplatam. Lo único que se guarda es el vínculo con Producto. */
export function FichaPublicacionDroplatam({
  publicacion,
  moneda,
  codigoPais,
  nombrePais,
  puedeEscribir,
  puedeVerCompras,
  siguiente,
  alCerrar,
}: {
  publicacion: FilaPublicacionDroplatam | undefined;
  moneda: MonedaPublicaciones;
  codigoPais: string;
  nombrePais: string;
  puedeEscribir: boolean;
  /** Solo un administrador: las compras del producto vinculado (el servidor lo vuelve a comprobar). */
  puedeVerCompras: boolean;
  siguiente?: () => void;
  alCerrar: () => void;
}) {
  const [productoAbierto, setProductoAbierto] = useState<string | null>(null);
  if (!publicacion) return null;
  const p = publicacion;
  return (
    <Ventana
      abierto
      alCerrar={alCerrar}
      lado="derecha"
      ancho="lg"
      titulo={
        <>
          <span className="text-sm font-medium text-muted-foreground tabular-nums">#{p.idDroplatam}</span>
          <span className="text-lg font-semibold">{p.nombre}</span>
          {p.conectado ? <Badge color="#30a46c">En Droplatam</Badge> : <Badge color="#e5484d">No aparece en Droplatam</Badge>}
        </>
      }
    >
      <div className="sticky top-[var(--alto-cabecera,3.8rem)] z-[5] flex flex-wrap gap-2 border-y border-border bg-card px-5 py-3">
        <a
          href="https://mx.droplatam.com.br/dashboard/products"
          target="_blank"
          rel="noopener noreferrer"
          className="flex h-16 w-24 shrink-0 flex-col items-center justify-center gap-1 rounded-lg border border-border bg-card px-2 py-1.5 text-center text-xs leading-tight font-bold hover:bg-muted"
        >
          <DroplatamIcon marca aria-hidden="true" className="h-5 w-5" />
          Abrir en Droplatam
        </a>
      </div>
      {!p.conectado && (
        <p role="note" className="m-0 flex items-start gap-2 border-b border-border px-5 py-3 text-sm">
          <span aria-hidden="true" className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-destructive" />
          <span>
            <span className="font-semibold">Ya no aparece en Droplatam.</span> La última lectura que lo encontró fue el {formatearFechaHora(p.ultimaVez)}. Se guarda aquí con sus datos de entonces.
          </span>
        </p>
      )}

      <div className="border-b border-border px-5 py-5">
        <Seccion icono={InventarioIcon} titulo="Producto vinculado (SKU)">
          <VinculoSkuDroplatam p={p} puedeEscribir={puedeEscribir} siguiente={siguiente} alAbrirProducto={setProductoAbierto} />
        </Seccion>
      </div>

      <div className="flex min-w-0 flex-col divide-y divide-border p-5">
        <Seccion icono={ProductoIcon} titulo="Producto">
          <div className="flex gap-4">
            <FotoAmpliable url={p.fotoUrl} nombre={p.nombre} tam="h-24 w-24" />
            <div className="grid min-w-0 flex-1 gap-3">
              <Dato etiqueta="Nombre en Droplatam">{p.nombre}</Dato>
              <div className="flex">
                <InsigniaConectadoDroplatam conectado={p.conectado} />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <Dato etiqueta="ID en Droplatam">{p.idDroplatam}</Dato>
                <Dato etiqueta="Tipo">{p.tipoDropi === "VARIABLE" ? "Con variaciones" : p.tipoDropi === "SIMPLE" ? "Simple" : p.tipoDropi || "—"}</Dato>
                <Dato etiqueta="Categoría">{p.categoria || "—"}</Dato>
                <Dato etiqueta="En el catálogo">{p.archivado ? "Archivado: no se puede vender" : p.privado ? "Privado" : "Público"}</Dato>
                <Dato etiqueta="Última lectura">{formatearFechaHora(p.ultimaVez)}</Dato>
              </div>
            </div>
          </div>
        </Seccion>

        <Seccion icono={MargenIcon} titulo="Precio y margen">
          <div className="grid gap-3 sm:grid-cols-2">
            <Dato etiqueta="Precio al dropshipper">
              <span className="font-semibold">
                <Monto valor={p.precio} moneda={moneda} />
              </span>
            </Dato>
            <Dato etiqueta="Precio sugerido">{p.precioSugerido === null ? "—" : <Monto valor={p.precioSugerido} moneda={moneda} />}</Dato>
            <Dato etiqueta="Costo" ayuda="El del producto en Gestión de IDs Dropi del país">
              {p.costo === null ? "—" : <Monto valor={p.costo} moneda={moneda} />}
            </Dato>
            <Dato etiqueta="Fulfillment" ayuda={p.fulfillmentPaga === "dropshipper" ? "No cuenta en el margen" : p.fulfillment === null ? "Ponlo en Configuración, fila «Droplatam»" : "El de Droplatam en Configuración"}>
              {p.fulfillmentPaga === "dropshipper" ? "Lo paga el dropshipper" : p.fulfillment === null ? "—" : <Monto valor={p.fulfillment} moneda={moneda} />}
            </Dato>
          </div>

          <dl className="grid grid-cols-2 gap-3 rounded-lg bg-muted px-4 py-3 text-sm tabular-nums">
            <div>
              <dt className="text-xs text-muted-foreground">Utilidad bruta</dt>
              <dd className="font-semibold">{p.utilidad === null ? "—" : <Monto valor={p.utilidad} moneda={moneda} />}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Margen bruto</dt>
              <dd className="flex items-center gap-1.5 font-semibold">
                {p.margen !== null && p.margen < MARGEN_BAJO && <span role="img" aria-label="Margen bajo" className="h-2 w-2 rounded-full bg-destructive" />}
                {p.margen === null ? "—" : `${Math.round(p.margen * 100)} %`}
              </dd>
            </div>
          </dl>
        </Seccion>

        {p.producto && plataformasDePais(codigoPais).length > 1 && (
          <Seccion icono={VentasIcon} titulo={`Ventas globales del país · ${nombrePais}`}>
            <VentasPlataformasProducto key={`${p.producto.id}-${codigoPais}`} id={p.producto.id} pais={codigoPais} />
          </Seccion>
        )}

        <Seccion icono={InventarioIcon} titulo="Stock">
          <AvisoEnCamino enCamino={p.enCamino} llegada={p.llegadaCamino} sinFecha={p.sinFechaCamino} sinEnvio={p.sinEnvioCamino} enCotizacion={p.enCotizacion} etapaCotizacion={p.etapaCotizacion} />
          <div className="grid gap-3 sm:grid-cols-2">
            <Dato etiqueta="En Droplatam" ayuda="Todas las bodegas de la cuenta en Droplatam.">
              <span className={p.stock === 0 ? "font-semibold text-destructive" : "font-semibold"}>{p.stock === null ? "—" : `${p.stock.toLocaleString("es-PA")} unidades`}</span>
            </Dato>
            <Dato etiqueta="Privatizadas" ayuda="Reservadas a dropshippers (abajo, a quién).">{p.stockPrivado === null ? "—" : `${p.stockPrivado.toLocaleString("es-PA")} unidades`}</Dato>
            <Dato etiqueta="Ventas 30 días" ayuda="Netas: pedidas menos canceladas, rechazadas y devueltas.">{p.ventas30 === null ? "Falta leer las ventas" : `${p.ventas30.toLocaleString("es-PA")} unidades`}</Dato>
          </div>
        </Seccion>

        <Seccion icono={DropshipperIcon} titulo="Privatizaciones">
          <Privatizaciones p={p} />
        </Seccion>

        {/* Quien ve «Compras» ya tiene ahí cada compra con su llegada aprox. (9 nov 2026, pedido de Alcides). */}
        {!puedeVerCompras && p.producto && p.producto.tipo !== "combo" && (
          <Seccion icono={ComprasIcon} titulo="En camino">
            <EnCaminoProducto key={`${p.producto.id}-${codigoPais}`} id={p.producto.id} pais={codigoPais} nombrePais={nombrePais} />
          </Seccion>
        )}

        {p.producto && p.producto.tipo !== "combo" && (
          <Seccion icono={InteligenciaIcon} titulo="Competencia del producto">
            <BloqueCompetencia key={`${p.producto.id}-${codigoPais}`} skuId={p.producto.id} pais={codigoPais} />
          </Seccion>
        )}

        {puedeVerCompras && p.producto && (
          <Seccion icono={ComprasIcon} titulo="Compras">
            <ComprasProducto key={p.producto.id} id={p.producto.id} />
          </Seccion>
        )}
      </div>
      <FichaProductoEmbebida productoId={productoAbierto} alCerrar={() => setProductoAbierto(null)} />
    </Ventana>
  );
}
