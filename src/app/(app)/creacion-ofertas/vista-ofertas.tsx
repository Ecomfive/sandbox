"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { OrigenProducto } from "@/components/testing/origen-producto";
import { Button } from "@/components/ui/button";
import { fieldClassSm } from "@/components/ui/field";
import { TarjetaEmergente } from "@/components/ui/tarjeta-emergente";
import { useToast } from "@/components/ui/toast";
import { PRECIO_MINIMO_OFERTA, type CostoAlibaba } from "@/lib/testing/oferta-alibaba";
import { buscarCostoAlibaba, eliminarOferta, enviarATest, guardarOferta } from "./actions";

export interface Oferta {
  id: string;
  orden: number;
  nombre: string;
  unidades: number;
  precio: number | null;
  notas: string | null;
}

export interface ProductoOferta {
  id: string;
  numero: number;
  nombre: string;
  fuente: string;
  codigoFuente: string;
  origenPais: string | null;
  proveedor: string | null;
  foto: string | null;
  /** Costo del proveedor por unidad, en dólares. */
  costo: number | null;
  precioReferencia: number | null;
  url: string | null;
  /** El costo estimado en Alibaba y el precio que sale de él; null si no se ha buscado. */
  alibaba: CostoAlibaba | null;
  ofertas: Oferta[];
}

const usd = (n: number | null) => (n === null ? "—" : `US$${n.toLocaleString("es-PA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);

/** Margen de una oferta: el precio menos el costo de sus unidades (y su porcentaje sobre el precio). */
function margen(precio: number | null, costo: number | null, unidades: number) {
  if (precio === null || costo === null || !precio) return null;
  const valor = precio - costo * unidades;
  return { valor, pct: (valor / precio) * 100 };
}

function FilaOferta({ producto, oferta, puedeEscribir, alListo }: { producto: ProductoOferta; oferta: Oferta | null; puedeEscribir: boolean; alListo: () => void }) {
  const [nombre, setNombre] = useState(oferta?.nombre ?? "");
  const [unidades, setUnidades] = useState(String(oferta?.unidades ?? 1));
  const [precio, setPrecio] = useState(oferta?.precio === null || oferta?.precio === undefined ? "" : String(oferta.precio));
  const [notas, setNotas] = useState(oferta?.notas ?? "");
  const [pendiente, iniciar] = useTransition();
  const { mostrarToast } = useToast();
  const cambiado =
    !oferta || nombre !== oferta.nombre || Number(unidades) !== oferta.unidades || (precio === "" ? null : Number(precio)) !== oferta.precio || notas !== (oferta.notas ?? "");
  // Sin costo del proveedor, el margen sale del estimado de Alibaba puesto en bodega.
  const estimado = producto.costo === null ? (producto.alibaba?.sugerido?.costoPuesto ?? null) : null;
  const m = margen(precio === "" ? null : Number(precio), producto.costo ?? estimado, Number(unidades) || 1);
  const etiqueta = oferta ? `oferta ${oferta.orden} de ${producto.nombre}` : `nueva oferta de ${producto.nombre}`;

  const guardar = () =>
    iniciar(async () => {
      const r = await guardarOferta({ id: oferta?.id, seleccionId: producto.id, nombre, unidades: Number(unidades), precio: precio === "" ? null : Number(precio), notas });
      if (r.error) return mostrarToast(r.error, "destructive");
      mostrarToast(oferta ? "Oferta guardada" : "Oferta creada");
      alListo();
    });

  return (
    <tr className="border-b border-border align-top last:border-0">
      <td className="px-3 py-2 text-muted-foreground tabular-nums">{oferta ? oferta.orden : "+"}</td>
      <td className="px-3 py-2">
        <input aria-label={`Nombre de la ${etiqueta}`} value={nombre} onChange={(e) => setNombre(e.target.value)} disabled={!puedeEscribir} placeholder="Ej: 2x1" className={`${fieldClassSm} w-full min-w-[8rem]`} />
      </td>
      <td className="px-3 py-2">
        <input aria-label={`Unidades de la ${etiqueta}`} type="number" min={1} max={99} value={unidades} onChange={(e) => setUnidades(e.target.value)} disabled={!puedeEscribir} className={`${fieldClassSm} w-16 tabular-nums`} />
      </td>
      <td className="px-3 py-2">
        <input aria-label={`Precio en dólares de la ${etiqueta}`} type="number" min={PRECIO_MINIMO_OFERTA} step="0.01" value={precio} onChange={(e) => setPrecio(e.target.value)} disabled={!puedeEscribir} placeholder="Ej: 39.99" className={`${fieldClassSm} w-24 tabular-nums`} />
      </td>
      <td className="px-3 py-2 tabular-nums whitespace-nowrap">
        {m ? (
          <span className={m.valor >= 0 ? "text-success" : "text-destructive"}>
            {estimado !== null && <span title="Con el costo estimado de Alibaba">≈ </span>}
            {usd(m.valor)} <span className="text-xs">({m.pct.toFixed(0)} %)</span>
          </span>
        ) : (
          <span className="text-muted-foreground">—</span>
        )}
      </td>
      <td className="px-3 py-2">
        <input aria-label={`Notas de la ${etiqueta}`} value={notas} onChange={(e) => setNotas(e.target.value)} disabled={!puedeEscribir} placeholder="Ej: con envío gratis" className={`${fieldClassSm} w-full min-w-[8rem]`} />
      </td>
      {puedeEscribir && (
        <td className="px-3 py-2 whitespace-nowrap">
          <span className="flex gap-1">
            <Button type="button" variant="secondary" className="!px-2.5 !py-1 text-xs" disabled={pendiente || !cambiado || !nombre.trim()} onClick={guardar}>
              {oferta ? "Guardar" : "Agregar"}
            </Button>
            {oferta && (
              <Button
                type="button"
                variant="ghost"
                className="text-xs"
                disabled={pendiente}
                onClick={() =>
                  iniciar(async () => {
                    const r = await eliminarOferta(oferta.id);
                    if (r.error) return mostrarToast(r.error, "destructive");
                    mostrarToast("Oferta quitada");
                    alListo();
                  })
                }
              >
                Quitar
              </Button>
            )}
          </span>
        </td>
      )}
    </tr>
  );
}

/**
 * «Enviar a Test»: con al menos una oferta con precio, crea su producto (en Test) y su test ya vinculados, y la fila pasa a
 * «En test» (sale de esta lista). Pide confirmación en el mismo botón: crea registros en Producto y Test productos.
 */
function BotonEnviarATest({ producto }: { producto: ProductoOferta }) {
  const router = useRouter();
  const { mostrarToast } = useToast();
  const [confirmar, setConfirmar] = useState(false);
  const [pendiente, iniciar] = useTransition();
  const lista = producto.ofertas.some((o) => o.precio !== null);
  if (!lista) return <span className="text-xs text-muted-foreground">Arma una oferta con precio para enviarlo a Test</span>;
  if (!confirmar)
    return (
      <Button type="button" className="!px-2.5 !py-1 text-xs" onClick={() => setConfirmar(true)}>
        Enviar a Test
      </Button>
    );
  return (
    <span className="flex items-center gap-1.5 text-xs">
      <span className="text-muted-foreground">Crea su producto y su test.</span>
      <Button
        type="button"
        className="!px-2.5 !py-1 text-xs"
        disabled={pendiente}
        onClick={() =>
          iniciar(async () => {
            const r = await enviarATest(producto.id);
            if (r.error) {
              mostrarToast(r.error, "destructive");
              setConfirmar(false);
              return;
            }
            mostrarToast(`Enviado a Test productos con el SKU ${r.sku}`);
            router.refresh();
          })
        }
      >
        {pendiente ? "Enviando…" : "Confirmar"}
      </Button>
      <Button type="button" variant="ghost" className="!px-2.5 !py-1 text-xs" disabled={pendiente} onClick={() => setConfirmar(false)}>
        Cancelar
      </Button>
    </span>
  );
}

const fechaCorta = (iso: string) => new Date(iso).toLocaleDateString("es-PA", { day: "numeric", month: "short", timeZone: "America/Panama" });

/** El costo en China, lo que cuesta puesto aquí y el precio que sale de ahí, con los anuncios que lo respaldan. */
function CostoEnAlibaba({ producto, puedeEscribir, alListo }: { producto: ProductoOferta; puedeEscribir: boolean; alListo: () => void }) {
  const { mostrarToast } = useToast();
  const [pendiente, iniciar] = useTransition();
  const a = producto.alibaba;
  const s = a?.sugerido ?? null;
  const usado = !!s && producto.ofertas.some((o) => o.unidades === 1 && o.precio === s.precio);

  const buscar = () =>
    iniciar(async () => {
      try {
        const r = await buscarCostoAlibaba(producto.id);
        if (r.error || !r.costo) return mostrarToast(r.error ?? "No se pudo buscar en Alibaba.", "destructive");
        mostrarToast(r.ofertaCreada ? `Oferta creada a ${usd(r.costo.sugerido?.precio ?? null)}` : "Costo de Alibaba actualizado");
      } catch {
        mostrarToast("La búsqueda tardó demasiado. Vuelve a intentar.", "destructive");
      }
      alListo();
    });
  const usar = () =>
    iniciar(async () => {
      if (!s) return;
      const r = await guardarOferta({ seleccionId: producto.id, nombre: "1 unidad", unidades: 1, precio: s.precio, notas: "Precio sugerido por el costo en Alibaba" });
      if (r.error) return mostrarToast(r.error, "destructive");
      mostrarToast("Oferta creada");
      alListo();
    });
  const boton = puedeEscribir && (
    <Button type="button" variant="secondary" className="!px-2.5 !py-1 text-xs" disabled={pendiente} onClick={buscar}>
      {pendiente ? "Buscando…" : a ? "Buscar otra vez" : "Buscar en Alibaba"}
    </Button>
  );

  if (!a)
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed border-border-control px-3 py-2.5 text-sm">
        <span className="text-muted-foreground">{pendiente ? "Buscando anuncios del mismo producto. Tarda hasta dos minutos." : "Sin costo de China todavía."}</span>
        {boton}
      </div>
    );
  return (
    <section aria-label={`Costo en Alibaba de ${producto.nombre}`} className="flex flex-col gap-2.5 rounded-lg border border-border bg-background px-3 py-2.5 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
        <dl className="flex flex-wrap gap-x-8 gap-y-2">
          <div>
            <dt className="text-xs text-muted-foreground">Costo en China (estimado)</dt>
            <dd className="m-0 font-semibold tabular-nums">
              {usd(a.costo)} <span className="font-normal text-muted-foreground">de {usd(a.costoMin)} a {usd(a.costoMax)}</span>
            </dd>
          </div>
          {s && (
            <>
              {s.factor && (
                <div>
                  <dt className="text-xs text-muted-foreground">Puesto en bodega (estimado)</dt>
                  <dd className="m-0 font-semibold tabular-nums">{usd(s.costoPuesto)}</dd>
                </div>
              )}
              <div>
                <dt className="text-xs text-muted-foreground">Precio sugerido</dt>
                <dd className="m-0 font-semibold tabular-nums">
                  {usd(s.precio)} <span className="font-normal text-muted-foreground">deja {usd(s.quedaParaAnuncios)} antes de anuncios</span>
                </dd>
              </div>
            </>
          )}
        </dl>
        <span className="flex gap-1.5">
          {puedeEscribir && s && !usado && producto.ofertas.length < 3 && (
            <Button type="button" className="!px-2.5 !py-1 text-xs" disabled={pendiente} onClick={usar}>
              Usar {usd(s.precio)}
            </Button>
          )}
          {boton}
        </span>
      </div>
      {!s && a.sugerido === null && <p className="m-0 text-destructive">Con ese costo ningún precio de los que usan cumple las reglas de margen. Revisa el costo antes de testearlo.</p>}
      {!a.confiable && <p className="m-0 text-warning">Por revisar: abre los anuncios antes de usar este costo. No se pudo comprobar que al menos dos existan.</p>}
      {s && !s.factor && <p className="m-0 text-muted-foreground">El precio va sin flete ni aduana: en Costos de producto faltan compras con esos gastos para estimarlos.</p>}
      <details className="text-xs">
        <summary className="cursor-pointer text-muted-foreground">
          {a.anuncios.length} {a.anuncios.length === 1 ? "anuncio" : "anuncios"} · {fechaCorta(a.buscadoEn)}
          {a.buscadoPor ? ` · ${a.buscadoPor}` : ""}
        </summary>
        <ul className="m-0 mt-2 flex list-none flex-col gap-1.5 p-0">
          {a.anuncios.map((x) => (
            <li key={x.url} className="flex flex-wrap items-baseline justify-between gap-x-3">
              <a href={x.url} target="_blank" rel="noopener noreferrer nofollow" className="min-w-0 flex-1 truncate underline-offset-2 hover:underline">
                {x.titulo}
              </a>
              <span className="tabular-nums text-muted-foreground">
                {x.precioMin === x.precioMax ? usd(x.precioMax) : `${usd(x.precioMin)} a ${usd(x.precioMax)}`}
                {x.minimo ? ` · mínimo ${x.minimo.toLocaleString("es-PA")}` : ""}
                {x.comprobado ? "" : " · sin comprobar"}
              </span>
            </li>
          ))}
        </ul>
        {a.nota && <p className="m-0 mt-2 text-muted-foreground">{a.nota}</p>}
      </details>
    </section>
  );
}

function TarjetaProducto({ producto, puedeEscribir }: { producto: ProductoOferta; puedeEscribir: boolean }) {
  const router = useRouter();
  // Una clave nueva tras crear vacía la fila de «nueva oferta».
  const [nueva, setNueva] = useState(0);
  const listo = () => {
    setNueva((n) => n + 1);
    router.refresh();
  };
  return (
    <article className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4" aria-labelledby={`oferta-${producto.id}`}>
      <header className="flex items-start gap-3">
        {producto.foto ? (
          <TarjetaEmergente
            clase="rounded-lg border border-border bg-card p-1.5 shadow-lg"
            contenido={
              // eslint-disable-next-line @next/next/no-img-element
              <img src={producto.foto} alt="" className="max-h-80 max-w-80 rounded-md object-contain" />
            }
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={producto.foto} alt="" className="h-14 w-14 rounded-md border border-border object-cover" />
          </TarjetaEmergente>
        ) : (
          <span className="h-14 w-14 shrink-0 rounded-md border border-dashed border-border-control" aria-hidden="true" />
        )}
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <h2 id={`oferta-${producto.id}`} className="font-semibold">
            {producto.nombre}
          </h2>
          <p className="text-xs text-muted-foreground tabular-nums">
            SEL-{String(producto.numero).padStart(4, "0")} · {producto.codigoFuente} · Costo {usd(producto.costo)} por unidad · Precio de referencia {usd(producto.precioReferencia)}
          </p>
          <p className="m-0 text-xs text-muted-foreground">
            <OrigenProducto pais={producto.origenPais} proveedor={producto.proveedor} enLinea />
          </p>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1.5">
          <span className="text-xs text-muted-foreground tabular-nums">{producto.ofertas.length} de 3</span>
          {puedeEscribir && <BotonEnviarATest producto={producto} />}
        </div>
      </header>
      <CostoEnAlibaba producto={producto} puedeEscribir={puedeEscribir} alListo={listo} />
      <div className="relative overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border text-left text-xs text-muted-foreground">
              <th className="px-3 py-1.5 font-medium">#</th>
              <th className="px-3 py-1.5 font-medium">Oferta</th>
              <th className="px-3 py-1.5 font-medium">Unidades</th>
              <th className="px-3 py-1.5 font-medium">Precio (US$)</th>
              <th className="px-3 py-1.5 font-medium">Margen</th>
              <th className="px-3 py-1.5 font-medium">Notas</th>
              {puedeEscribir && <th className="px-3 py-1.5 font-medium">
                <span className="sr-only">Acciones</span>
              </th>}
            </tr>
          </thead>
          <tbody>
            {producto.ofertas.map((o) => (
              <FilaOferta key={`${o.id}-${o.nombre}-${o.precio}-${o.unidades}`} producto={producto} oferta={o} puedeEscribir={puedeEscribir} alListo={listo} />
            ))}
            {puedeEscribir && producto.ofertas.length < 3 && <FilaOferta key={`nueva-${nueva}`} producto={producto} oferta={null} puedeEscribir alListo={listo} />}
            {!puedeEscribir && !producto.ofertas.length && (
              <tr>
                <td colSpan={6} className="px-3 py-3 text-center text-muted-foreground">
                  Sin ofertas todavía.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </article>
  );
}

/** Los productos en «Crear oferta», uno debajo del otro, con sus ofertas editables en su sitio. */
export function VistaOfertas({ productos, puedeEscribir }: { productos: ProductoOferta[]; puedeEscribir: boolean }) {
  if (!productos.length)
    return (
      <p className="rounded-[10px] border border-border bg-card px-4 py-10 text-center text-sm text-muted-foreground">
        No hay productos en «Crear oferta». En Selección de productos, pasa un producto a ese estado.
      </p>
    );
  return (
    <div className="flex flex-col gap-4">
      {productos.map((p) => (
        <TarjetaProducto key={p.id} producto={p} puedeEscribir={puedeEscribir} />
      ))}
    </div>
  );
}
