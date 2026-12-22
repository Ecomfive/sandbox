"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { CamposMerma } from "@/components/inventario/campos-merma";
import type { IconoComp } from "@/components/tabla/botones-vista";
import { TablaDatos, type ColumnaTabla } from "@/components/tabla/tabla-datos";
import { CodigosProducto } from "@/components/ui/codigos-producto";
import { fieldClass, labelClassSm } from "@/components/ui/field";
import { MiniaturaFoto } from "@/components/ui/miniatura-foto";
import { useToast } from "@/components/ui/toast";
import { Ventana } from "@/components/ui/ventana";
import { formatearFecha } from "@/lib/formato";
import { CalendarioIcon, EstadoIcon, InventarioIcon, ProductoIcon, UsuariosIcon } from "@/lib/nav-icons";
import type { NombreFilas } from "@/lib/tabla/pie";
import { MAX_MOTIVO_TRASLADO, revisarTrasladoDanado } from "@/lib/wms/defectuosos";
import { leerMerma, numeroDiferencia } from "@/lib/wms/diferencias";
import { transferirDefectuoso } from "./actions";
import { pasarAFinanzas } from "./registro-actions";
import { DEF_DEFECTUOSOS, type FilaDefectuoso } from "./def-defectuosos";

const NOMBRE: NombreFilas = { singular: "producto dañado", plural: "productos dañados" };
const ICONOS: Record<string, IconoComp> = { bodega: InventarioIcon, producto: ProductoIcon, danado: InventarioIcon, finanzas: EstadoIcon, marcado: CalendarioIcon, motivo: EstadoIcon, por: UsuariosIcon };
const num = (n: number) => n.toLocaleString("es-PA");
const hace = (d: number | null) => (d === null ? "" : d === 0 ? "hoy" : d === 1 ? "hace 1 día" : `hace ${num(d)} días`);

type Contexto = { puedeTransferir: boolean; abrir: (f: FilaDefectuoso) => void };

const COLUMNAS: ColumnaTabla<FilaDefectuoso, Contexto>[] = [
  {
    id: "producto",
    label: "Producto",
    ocultable: false,
    render: (f) => (
      <span className="flex items-start gap-2">
        <MiniaturaFoto url={f.foto} nombre={f.producto} />
        <span className="min-w-0">
          <span className="block font-medium">{f.producto}</span>
          <span className="block text-xs text-muted-foreground">{f.sku}</span>
        </span>
      </span>
    ),
  },
  { id: "codigos", label: "N.º y barras", ocultable: true, render: (f) => <CodigosProducto numero={f.numero} barras={f.barras} /> },
  { id: "bodega", label: "Bodega", ocultable: true, render: (f) => f.bodega },
  { id: "danado", label: "Unidades dañadas", ocultable: false, alinear: "derecha", clase: "tabular-nums font-semibold", render: (f) => num(f.danado), total: (fs) => num(fs.reduce((t, f) => t + f.danado, 0)) },
  {
    id: "finanzas",
    label: "Finanzas",
    ocultable: true,
    render: (f) =>
      f.porEnviar === null ? (
        <span className="text-muted-foreground">—</span>
      ) : (
        <span>
          {f.porEnviar > 0 && <span className="block font-medium text-warning">{f.porEnviar === f.danado ? "Por enviar" : `${num(f.porEnviar)} por enviar`}</span>}
          {f.enviado && (
            <span className={`block ${f.porEnviar > 0 ? "text-xs text-muted-foreground" : ""}`}>
              {f.porEnviar > 0 ? `${num(f.danado - f.porEnviar)} ${f.danado - f.porEnviar === 1 ? "enviada" : "enviadas"}` : "Enviado a Finanzas"} el {formatearFecha(f.enviado.fecha)}
              <span className="block text-xs text-muted-foreground">{numeroDiferencia(f.enviado.numero)}</span>
            </span>
          )}
          {f.porEnviar === 0 && !f.enviado && "Enviado a Finanzas"}
        </span>
      ),
  },
  {
    id: "marcado",
    label: "Marcado el",
    ocultable: true,
    render: (f) =>
      f.marcadoEn ? (
        <span>
          <span className="block">{formatearFecha(f.marcadoEn.slice(0, 10))}</span>
          <span className="block text-xs text-muted-foreground">
            {hace(f.dias)}
            {f.primeraEn && f.primeraEn.slice(0, 10) !== f.marcadoEn.slice(0, 10) ? ` · el primero el ${formatearFecha(f.primeraEn.slice(0, 10))}` : ""}
          </span>
        </span>
      ) : (
        <span className="text-muted-foreground">Sin fecha en el libro</span>
      ),
  },
  { id: "motivo", label: "Motivo", ocultable: true, render: (f) => (f.motivo || f.referencia ? <span className="text-sm">{f.motivo ?? f.referencia}</span> : <span className="text-muted-foreground">—</span>) },
  { id: "por", label: "Marcado por", ocultable: true, render: (f) => f.por ?? <span className="text-muted-foreground">—</span> },
  {
    id: "acciones",
    label: "",
    ocultable: false,
    render: (f, c) =>
      c.puedeTransferir ? (
        f.conVencimiento ? (
          <span className="text-xs text-muted-foreground">Con lotes: usa un traslado por lote</span>
        ) : (
          <button type="button" onClick={() => c.abrir(f)} className="min-h-9 cursor-pointer rounded-md border border-primario/30 bg-primario-suave px-3 text-xs font-semibold text-primario hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground">
            Transferir
          </button>
        )
      ) : null,
  },
];

/**
 * Inventario › Defectuosos (27 nov 2026, pedido de Hernán): lo dañado de cada bodega del país, con el día en que se marcó, el motivo y quién. La persona a cargo del inventario (Dinora) o un administrador lo puede
 * transferir a otra bodega: allá llega como dañado. Para marcar, devolver a disponible o dar de baja está «Defectuoso» en la ficha del producto (pestaña Stock).
 */
export function TablaDefectuosos({ filas, bodegas, puedeTransferir, puedeEnviar }: { filas: FilaDefectuoso[]; bodegas: { id: string; nombre: string }[]; puedeTransferir: boolean; puedeEnviar: boolean }) {
  const router = useRouter();
  const { mostrarToast } = useToast();
  const [elegida, setElegida] = useState<FilaDefectuoso | null>(null);
  const [hacia, setHacia] = useState("");
  const [cantidad, setCantidad] = useState("");
  const [motivo, setMotivo] = useState("");
  const [enviando, iniciar] = useTransition();
  // «Pasar a Finanzas»: las filas marcadas con algo por enviar.
  const [aFinanzas, setAFinanzas] = useState<{ filas: FilaDefectuoso[]; quitar: () => void } | null>(null);
  const [merma, setMerma] = useState({ origen: "", tienda: "" });
  const [nota, setNota] = useState("");
  const [errorEnvio, setErrorEnvio] = useState<string | null>(null);
  const porEnviar = (fs: FilaDefectuoso[]) => fs.reduce((t, f) => t + (f.porEnviar ?? 0), 0);
  const pasar = () => {
    if (!aFinanzas) return;
    const m = leerMerma({ ...merma, nota });
    if ("error" in m) return setErrorEnvio(m.error);
    iniciar(async () => {
      const r = await pasarAFinanzas({ filas: aFinanzas.filas.map((f) => ({ skuId: f.skuId, bodegaId: f.bodegaId })), ...merma, nota }).catch(() => ({ error: "No se pudo enviar." }) as { error?: string; mensaje?: string });
      if (r.mensaje) mostrarToast(r.mensaje, "success");
      if (r.error) mostrarToast(r.error, "destructive");
      if (!r.mensaje) return setErrorEnvio(r.error ?? "No se pudo enviar.");
      aFinanzas.quitar();
      setAFinanzas(null);
      router.refresh();
    });
  };
  // Los botones de bodega de arriba (como en el prototipo): «Todas» o una.
  const [filtro, setFiltro] = useState<string | null>(null);
  const abrir = (f: FilaDefectuoso) => {
    setElegida(f);
    setHacia("");
    setCantidad(String(f.danado));
    setMotivo("");
  };
  const destinos = elegida ? bodegas.filter((b) => b.id !== elegida.bodegaId) : [];
  const revisado = elegida ? revisarTrasladoDanado({ desde: elegida.bodegaId, hacia, cantidad, danado: elegida.danado, motivo }) : null;
  const enviar = () =>
    iniciar(async () => {
      if (!elegida || !revisado || "error" in revisado) return;
      const r = await transferirDefectuoso({ skuId: elegida.skuId, desde: elegida.bodegaId, hacia: revisado.hacia, cantidad: revisado.cantidad, motivo: revisado.motivo ?? "" }).catch(() => ({ error: "No se pudo hacer el traslado." }) as { error?: string; mensaje?: string });
      if (r.error) return mostrarToast(r.error, "destructive");
      mostrarToast(r.mensaje ?? "Traslado hecho.");
      setElegida(null);
      router.refresh();
    });

  const unidades = filas.reduce((t, f) => t + f.danado, 0);
  const conDanado = [...new Map(filas.map((f) => [f.bodegaId, f.bodega])).entries()].sort((a, b) => a[1].localeCompare(b[1], "es"));
  const enBodegas = conDanado.length;
  const visibles = filtro ? filas.filter((f) => f.bodegaId === filtro) : filas;
  const chip = (activo: boolean) =>
    `min-h-9 cursor-pointer rounded-full border px-3 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground ${activo ? "border-primario bg-primario text-white" : "border-border-control bg-card text-foreground hover:bg-muted"}`;

  return (
    <>
      <p className="m-0 flex flex-wrap gap-x-5 gap-y-1 rounded-lg border border-border bg-card px-4 py-2.5 text-sm">
        <span>
          <b className="tabular-nums">{num(unidades)}</b> {unidades === 1 ? "unidad dañada" : "unidades dañadas"}
        </span>
        <span>
          <b className="tabular-nums">{num(filas.length)}</b> {filas.length === 1 ? "producto" : "productos"}
        </span>
        <span>
          en <b className="tabular-nums">{num(enBodegas)}</b> {enBodegas === 1 ? "bodega" : "bodegas"}
        </span>
        {porEnviar(filas) > 0 && (
          <span>
            <b className="tabular-nums">{num(porEnviar(filas))}</b> por enviar a Finanzas
          </span>
        )}
        <span className="text-muted-foreground">Para marcar, devolver a disponible o dar de baja: «Defectuoso» en la ficha del producto (pestaña Stock).</span>
      </p>
      {conDanado.length > 1 && (
        <div role="group" aria-label="Filtrar por bodega" className="flex flex-wrap gap-1.5">
          <button type="button" aria-pressed={!filtro} onClick={() => setFiltro(null)} className={chip(!filtro)}>
            Todas · {num(unidades)}
          </button>
          {conDanado.map(([id, nombre]) => (
            <button key={id} type="button" aria-pressed={filtro === id} onClick={() => setFiltro(filtro === id ? null : id)} className={chip(filtro === id)}>
              {nombre} · {num(filas.filter((f) => f.bodegaId === id).reduce((t, f) => t + f.danado, 0))}
            </button>
          ))}
        </div>
      )}
      <TablaDatos
        def={DEF_DEFECTUOSOS}
        filas={visibles}
        columnas={COLUMNAS}
        contexto={{ puedeTransferir, abrir }}
        iconos={ICONOS}
        nombre={NOMBRE}
        claveFila={(f) => f.id}
        seleccion={
          puedeEnviar && filas.some((f) => f.porEnviar)
            ? {
                etiqueta: (f) => `Elegir ${f.producto} en ${f.bodega}`,
                barra: (marcadas, quitar) => {
                  const pendientes = marcadas.filter((f) => f.porEnviar);
                  return (
                    <div role="region" aria-label="Productos elegidos" className="sticky bottom-24 z-30 mx-auto my-3 flex w-fit max-w-[calc(100%-1.5rem)] flex-wrap items-center gap-2 rounded-xl border border-border-control bg-card px-3 py-2 text-sm shadow-lg">
                      <p role="status" className="m-0 mr-1 font-medium tabular-nums">
                        {pendientes.length ? `${num(porEnviar(pendientes))} ${porEnviar(pendientes) === 1 ? "unidad" : "unidades"} por enviar` : "Ya están en Finanzas"}
                      </p>
                      <button
                        type="button"
                        disabled={!pendientes.length}
                        onClick={() => {
                          setMerma({ origen: "", tienda: "" });
                          setNota("");
                          setErrorEnvio(null);
                          setAFinanzas({ filas: pendientes, quitar });
                        }}
                        className="min-h-9 cursor-pointer rounded-md bg-primario px-3 text-sm font-semibold text-white disabled:cursor-default disabled:opacity-50"
                      >
                        Pasar a Finanzas
                      </button>
                      <button type="button" onClick={quitar} className="min-h-9 cursor-pointer rounded-md px-2 text-sm text-muted-foreground hover:bg-muted">
                        Quitar
                      </button>
                    </div>
                  );
                },
              }
            : undefined
        }
        ariaLabel="Productos dañados por bodega"
        vacio="No hay unidades dañadas en las bodegas de este país."
      />
      <Ventana abierto={!!aFinanzas} alCerrar={() => !enviando && setAFinanzas(null)} titulo="Pasar a Finanzas" ancho="sm">
        {aFinanzas && (
          <form
            noValidate
            className="flex flex-col gap-3 p-5 text-sm"
            onSubmit={(e) => {
              e.preventDefault();
              pasar();
            }}
          >
            <ul className="m-0 flex max-h-40 list-none flex-col gap-0.5 overflow-y-auto rounded-lg border border-border p-2 text-xs">
              {aFinanzas.filas.map((f) => (
                <li key={f.id} className="flex justify-between gap-3">
                  <span className="min-w-0 truncate">{f.producto}</span>
                  <span className="shrink-0 tabular-nums">{num(f.porEnviar ?? 0)} u.</span>
                </li>
              ))}
            </ul>
            <p className="m-0 text-xs text-muted-foreground">Llegan a Mermas por aprobar con el mismo origen, tienda y nota. Si son distintos, envíalas por separado. El inventario no cambia: siguen dañadas en su bodega.</p>
            <CamposMerma
              {...merma}
              alCambiar={(m) => {
                setMerma(m);
                setErrorEnvio(null);
              }}
            />
            <label className="flex flex-col gap-1">
              <span className={labelClassSm}>Nota</span>
              <textarea
                value={nota}
                onChange={(e) => {
                  setNota(e.target.value);
                  setErrorEnvio(null);
                }}
                rows={2}
                maxLength={600}
                required
                placeholder="Ej.: muestras abiertas en noviembre"
                className={`${fieldClass} h-auto py-1.5`}
              />
            </label>
            {errorEnvio && (
              <p role="alert" className="m-0 text-xs font-semibold text-destructive">
                {errorEnvio}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setAFinanzas(null)} disabled={enviando} className="min-h-9 cursor-pointer rounded-md border border-border-control bg-card px-4 text-sm font-medium hover:bg-muted">
                Cancelar
              </button>
              <button type="submit" disabled={enviando} className="min-h-9 cursor-pointer rounded-md bg-primario px-4 text-sm font-semibold text-white disabled:cursor-default disabled:opacity-50">
                {enviando ? "Enviando…" : `Enviar ${num(porEnviar(aFinanzas.filas))} u.`}
              </button>
            </div>
          </form>
        )}
      </Ventana>
      <Ventana abierto={!!elegida} alCerrar={() => !enviando && setElegida(null)} titulo={elegida ? `Transferir dañados: ${elegida.producto}` : ""} ancho="sm">
        {elegida && (
          <form
            className="flex flex-col gap-3 p-5 text-sm"
            onSubmit={(e) => {
              e.preventDefault();
              enviar();
            }}
          >
            <p className="m-0 text-muted-foreground">
              Desde <b className="text-foreground">{elegida.bodega}</b>, donde hay {num(elegida.danado)} {elegida.danado === 1 ? "unidad dañada" : "unidades dañadas"}. Allá llegan como dañadas: siguen sin venderse.
            </p>
            <label className="flex flex-col gap-1">
              <span className={labelClassSm}>A qué bodega</span>
              <select value={hacia} onChange={(e) => setHacia(e.target.value)} className={fieldClass} required>
                <option value="">Elige la bodega</option>
                {destinos.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.nombre}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span className={labelClassSm}>Cuántas unidades</span>
              <input type="number" inputMode="numeric" min={1} max={elegida.danado} step={1} value={cantidad} onChange={(e) => setCantidad(e.target.value)} className={`${fieldClass} w-32 tabular-nums`} required />
            </label>
            <label className="flex flex-col gap-1">
              <span className={labelClassSm}>Motivo (opcional)</span>
              <input type="text" maxLength={MAX_MOTIVO_TRASLADO} value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Ej.: van a garantía" className={fieldClass} />
            </label>
            {revisado && "error" in revisado && (hacia || cantidad !== String(elegida.danado)) && (
              <p role="alert" className="m-0 text-xs font-semibold text-destructive">
                {revisado.error}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setElegida(null)} disabled={enviando} className="min-h-9 cursor-pointer rounded-md border border-border-control bg-card px-4 text-sm font-medium hover:bg-muted">
                Cancelar
              </button>
              <button type="submit" disabled={enviando || !revisado || "error" in revisado} className="min-h-9 cursor-pointer rounded-md bg-primario px-4 text-sm font-semibold text-white disabled:cursor-default disabled:opacity-50">
                {enviando ? "Transfiriendo…" : "Transferir"}
              </button>
            </div>
          </form>
        )}
      </Ventana>
    </>
  );
}
