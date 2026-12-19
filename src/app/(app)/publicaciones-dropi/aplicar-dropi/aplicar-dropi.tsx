"use client";

import { montoDePais } from "@/lib/moneda/simbolo";
import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { anilloFoco } from "@/components/ui/field";
import { origenDropi, VERSION_FAVORITO } from "@/lib/publicaciones/marcador-aplicar-dropi";
import { recordarVersionFavorito } from "@/components/extension/avisos-version";
import { quienesDe, unidadesTotales } from "@/lib/publicaciones/privatizar-dropi";
import { CDN_FOTOS_DROPI } from "@/lib/publicaciones/republicar-dropi";
import { codigoBodega } from "@/lib/publicaciones/sincronizar-dropi";
import { textoVariacion } from "@/lib/publicaciones/stock-dropi";
import { porOrdenesPendientes } from "@/lib/publicaciones/archivar";
import { guardarResultadosDropi, pendientesParaDropi, type CambioParaDropi } from "../aplicar-actions";

/** Un monto con el símbolo de la moneda del país de esta ventana (`?p=` de la pestaña de Dropi que la abrió: «₡» en Costa Rica, «MX$» en México). */
const montoUrl = (v: number) => montoDePais(v, typeof window === "undefined" ? "PA" : new URLSearchParams(window.location.search).get("p") ?? "PA");

type Resultado = { id: string; ok: boolean; error?: string; nuevo?: number; archivado?: boolean; aviso?: string; salida?: boolean; antes?: number; stock?: number; archivoPendiente?: string | null; b280?: number };
type Estado =
  | { tipo: "cargando" }
  | { tipo: "sin_dropi"; mensaje: string }
  | { tipo: "elegir"; cambios: CambioParaDropi[] }
  | { tipo: "aplicando"; cambios: CambioParaDropi[]; hechos: number }
  | { tipo: "listo"; cambios: CambioParaDropi[]; resultados: Resultado[]; guardado: string | null; pospuestos: number };

const caja = "rounded-lg border border-border bg-card px-4 py-3 text-sm";
const claseSecundario = `inline-flex w-fit items-center rounded-md border border-border bg-card px-3 py-2 text-sm font-medium hover:bg-muted ${anilloFoco}`;

/**
 * Habla con la pestaña de Dropi que la abrió (solo con esa ventana y su origen, `https://app.dropi.<país>`): primero muestra los
 * cambios pendientes para que la persona pueda posponer los que no quiera (siguen pendientes para la próxima vez); «Aplicar en Dropi»
 * le manda solo los demás, recibe el avance y los resultados, y los guarda. La sesión de Dropi nunca llega aquí.
 */
/** Baja por el servidor una foto del CDN de Dropi (`/api/publicaciones-dropi/foto`, que solo acepta ese CDN) y se la manda al favorito. */
async function pasarFoto(dropi: Window, origen: string, id: unknown, url: unknown) {
  if (typeof id !== "string" || typeof url !== "string" || !url.startsWith(`${CDN_FOTOS_DROPI}/`)) return;
  try {
    const r = await fetch(`/api/publicaciones-dropi/foto?u=${encodeURIComponent(url)}`, { cache: "no-store" });
    if (!r.ok) return dropi.postMessage({ tipo: "foto", id, error: `${r.status}: ${(await r.text()).slice(0, 120)}` }, origen);
    dropi.postMessage({ tipo: "foto", id, blob: await r.blob() }, origen);
  } catch (e) {
    dropi.postMessage({ tipo: "foto", id, error: String((e as Error)?.message ?? e) }, origen);
  }
}

export function AplicarDropi({ puedeEscribir }: { puedeEscribir: boolean }) {
  const [estado, setEstado] = useState<Estado>({ tipo: "cargando" });
  const iniciada = useRef(false);
  // Lo que se mandó a Dropi esta vez y cuántos se pospusieron: lo necesita el listener cuando llegan los resultados.
  const enviados = useRef<{ cambios: CambioParaDropi[]; pospuestos: number }>({ cambios: [], pospuestos: 0 });

  useEffect(() => {
    if (iniciada.current) return;
    iniciada.current = true;
    const pais = (new URLSearchParams(window.location.search).get("p") ?? "").toLowerCase();
    const origen = origenDropi(pais);
    const dropi = window.opener as Window | null;
    if (!puedeEscribir) return void setEstado({ tipo: "sin_dropi", mensaje: "Tu rol solo puede ver Gestión de IDs Dropi: no puede aplicar cambios." });
    if (!origen || !dropi) return void setEstado({ tipo: "sin_dropi", mensaje: "Esta ventana se abre con el favorito «Aplicar en Dropi», pulsado con Dropi abierto." });
    // Un favorito viejo (otra versión, o de antes de las versiones) no aplica nada: puede llevar un error ya corregido.
    const version = new URLSearchParams(window.location.search).get("v");
    // Se recuerda con qué versión se pulsó, para avisar en Gestión de IDs si quedó viejo (19 dic 2026).
    recordarVersionFavorito("aplicar-dropi", version);
    // Sin el código de la pulsación (`k`) tampoco: es un favorito de antes del 20 nov 2026.
    if (version !== VERSION_FAVORITO || !new URLSearchParams(window.location.search).get("k"))
      return void setEstado({
        tipo: "sin_dropi",
        mensaje: `Tu favorito «Aplicar en Dropi» está desactualizado (${version ? `versión ${version}` : "sin versión"}; la actual es la ${VERSION_FAVORITO}). Abre Gestión de IDs Dropi › «Cómo aplicar en Dropi», arrastra el favorito nuevo a la barra (reemplaza el viejo) y vuelve a pulsarlo con Dropi abierto. No se aplicó nada.`,
      });
    const alRecibir = async (e: MessageEvent) => {
      if (e.origin !== origen || e.source !== dropi || !e.data) return;
      // El favorito pide una foto que el navegador no le deja bajar del CDN de Dropi: la baja el servidor y se la devuelve.
      if (e.data.tipo === "foto") return void pasarFoto(dropi, origen, e.data.id, e.data.url);
      if (e.data.tipo === "progreso") setEstado((s) => (s.tipo === "aplicando" ? { ...s, hechos: Number(e.data.hechos) || 0 } : s));
      if (e.data.tipo !== "resultados") return;
      window.removeEventListener("message", alRecibir);
      // Otra pulsación ya estaba aplicando en esa pestaña de Dropi: esta no hizo nada.
      if (e.data.ocupado) return void setEstado({ tipo: "sin_dropi", mensaje: "«Aplicar en Dropi» ya estaba trabajando en la pestaña de Dropi: espera a que termine y vuelve a pulsar el favorito. No se aplicó nada desde esta ventana." });
      const resultados = (Array.isArray(e.data.resultados) ? e.data.resultados : []) as Resultado[];
      const { cambios, pospuestos } = enviados.current;
      setEstado({ tipo: "listo", cambios, resultados, guardado: "Guardando…", pospuestos });
      const r = await guardarResultadosDropi(pais, resultados).catch(() => ({ error: "No se pudieron guardar los resultados." }));
      setEstado({ tipo: "listo", cambios, resultados, guardado: r.error ?? null, pospuestos });
    };
    window.addEventListener("message", alRecibir);
    void pendientesParaDropi(pais)
      .catch(() => ({ error: "No se pudieron leer los cambios pendientes.", cambios: undefined }))
      .then((r) => {
        if (r.error || !r.cambios) {
          window.removeEventListener("message", alRecibir);
          return setEstado({ tipo: "sin_dropi", mensaje: r.error ?? "No se pudieron leer los cambios pendientes." });
        }
        if (!r.cambios.length) {
          window.removeEventListener("message", alRecibir);
          return setEstado({ tipo: "listo", cambios: [], resultados: [], guardado: null, pospuestos: 0 });
        }
        setEstado({ tipo: "elegir", cambios: r.cambios });
      });
    return () => window.removeEventListener("message", alRecibir);
  }, [puedeEscribir]);

  /** Manda a Dropi solo los cambios elegidos (los no pospuestos); el favorito los aplica uno por uno. */
  function aplicar(cambios: CambioParaDropi[], pospuestos: number) {
    const dropi = window.opener as Window | null;
    const origen = origenDropi((new URLSearchParams(window.location.search).get("p") ?? "").toLowerCase());
    if (!dropi || !origen || dropi.closed) return void setEstado({ tipo: "sin_dropi", mensaje: "La pestaña de Dropi se cerró: vuelve a pulsar «Aplicar en Dropi» con Dropi abierto." });
    enviados.current = { cambios, pospuestos };
    setEstado({ tipo: "aplicando", cambios, hechos: 0 });
    // Solo a la pulsación que abrió esta ventana (`k`, 20 nov 2026): otro favorito que siga escuchando en la pestaña no aplica nada.
    const k = new URLSearchParams(window.location.search).get("k") ?? "";
    dropi.postMessage(
      {
        tipo: "aplicar",
        k,
        cambios: cambios.map(({ id, tipo, quitarPrivados, restaurar, nuevo, producto, nombre, guia, precio, sugerido, descripcion, fotos, galeria, datos, privatizar, stock, devolver, reserva, republicar, pack, sumar }) => ({
          id,
          tipo,
          quitarPrivados,
          restaurar,
          nuevo,
          producto,
          nombre,
          guia,
          precio,
          sugerido,
          descripcion,
          fotos,
          galeria,
          datos: tipo === "privatizar" ? privatizar : tipo === "stock" ? stock : tipo === "reserva" ? reserva : tipo === "apagar" ? devolver : tipo === "republicar" ? (pack ?? republicar ?? sumar) : datos,
        })),
      },
      origen,
    );
  }

  const cerrar = (
    <div className="flex flex-wrap gap-2">
      <button type="button" onClick={() => window.close()} className={claseSecundario}>
        Cerrar
      </button>
      <Link href="/publicaciones-dropi" className={claseSecundario}>
        Ir a Gestión de IDs Dropi
      </Link>
    </div>
  );

  if (estado.tipo === "cargando") return <p className={`${caja} m-0 text-muted-foreground`}>Buscando los cambios pendientes…</p>;
  if (estado.tipo === "sin_dropi")
    return (
      <div className="flex flex-col gap-3">
        <p role="alert" className={`${caja} m-0 text-muted-foreground`}>
          {estado.mensaje}
        </p>
        {cerrar}
      </div>
    );
  if (estado.tipo === "elegir") return <ElegirCambios cambios={estado.cambios} alAplicar={aplicar} cerrar={cerrar} />;
  if (estado.tipo === "aplicando")
    return (
      <div role="status" className={`${caja} flex flex-col gap-2`}>
        <p className="m-0 font-semibold">
          Aplicando en Dropi: {estado.hechos} de {estado.cambios.length}…
        </p>
        <p className="m-0 text-muted-foreground">No cierres esta ventana ni la pestaña de Dropi hasta que termine.</p>
      </div>
    );
  const porId = new Map(estado.resultados.map((r) => [r.id, r]));
  // Un apagado que quedó sin stock pero sin archivar no está terminado: sigue pendiente (se reintenta en el próximo «Aplicar en Dropi»).
  // Sin archivar por órdenes en curso no cuenta como pendiente (8 nov 2026): el sistema lo da por hecho y deja una tarea para archivarlo en un mes.
  const conTarea = (c: CambioParaDropi, r: Resultado | undefined) => !!r && ((c.tipo === "apagar" && r.ok && !r.archivado) || (c.tipo === "archivar" && !r.ok && !c.restaurar)) && porOrdenesPendientes(r.error);
  const sinArchivar = (c: CambioParaDropi, r: Resultado | undefined) => c.tipo === "apagar" && !!r?.ok && !r.archivado && !conTarea(c, r);
  const aplicados = estado.cambios.filter((c) => (porId.get(c.id)?.ok && !sinArchivar(c, porId.get(c.id))) || conTarea(c, porId.get(c.id))).length;
  return (
    <div className="flex flex-col gap-3">
      <div role="status" className={`${caja} flex flex-col gap-1`}>
        <p className="m-0 font-semibold">
          {estado.cambios.length === 0 ? "No hay cambios pendientes para Dropi." : `Listo: ${aplicados} de ${estado.cambios.length} cambiados en Dropi.`}
        </p>
        {estado.pospuestos > 0 && <p className="m-0 text-muted-foreground">{estado.pospuestos === 1 ? "1 cambio pospuesto sigue pendiente." : `${estado.pospuestos} cambios pospuestos siguen pendientes.`}</p>}
        {estado.guardado && <p className={`m-0 ${estado.guardado === "Guardando…" ? "text-muted-foreground" : "text-destructive"}`}>{estado.guardado}</p>}
      </div>
      {estado.cambios.length > 0 && (
        <ul className="m-0 flex list-none flex-col divide-y divide-border rounded-lg border border-border bg-card p-0 text-sm">
          {estado.cambios.map((c) => {
            const r = porId.get(c.id);
            return (
              <li key={c.id} className="flex flex-col gap-0.5 px-4 py-2.5">
                <DetalleCambio c={c} />
                <span className={`text-xs font-medium ${(r?.ok && !sinArchivar(c, r)) || conTarea(c, r) ? "text-success" : "text-destructive"}`}>
                  {r && conTarea(c, r)
                    ? `Sin stock en Dropi, pero no deja archivarlo por órdenes en curso: quedó una tarea para archivarlo en un mes`
                    : r
                    ? r.ok
                      ? c.tipo === "republicar" && c.pack
                        ? `Pack x${c.pack.pack} creado: ID nuevo ${r.nuevo ?? "—"} en 0 (las ${c.pack.temporal} temporales ya salieron). El ID ${c.producto} sigue activo con su stock${r.aviso ? `. ${r.aviso}` : ""}`
                        : c.tipo === "republicar" && c.republicar
                        ? `Republicada: ID nuevo ${r.nuevo ?? "—"} en 0 (las ${c.republicar.temporal} temporales ya salieron). El ID ${c.producto} sigue activo con su stock de la bodega de Dropi: quedó la tarea de pedirle a Dropi el traslado${r.b280 ? ` de ${r.b280} u.` : ""} (con el mensaje listo) y la de archivarlo en un mes${r.aviso ? `. ${r.aviso}` : ""}`
                        : c.tipo === "republicar"
                        ? `Republicada: ID nuevo ${r.nuevo ?? "—"}; la vieja quedó ${r.archivoPendiente ? "sin stock (Dropi no deja archivarla por órdenes en curso: quedó una tarea para archivarla en un mes)" : "archivada y sin stock"}${r.aviso ? `. ${r.aviso} Quedó una tarea para hacerlo.` : ""}`
                        : c.tipo === "apagar"
                          ? r.archivado
                            ? c.devolver
                              ? `Privatización quitada: las unidades volvieron al ID ${c.devolver.publico} y el privado quedó archivado`
                              : "Apagado y archivado en Dropi"
                            : `Sin stock en Dropi, falta archivar: ${r.error ?? "Dropi no lo dejó"}`
                          : c.tipo === "archivar"
                            ? c.restaurar
                              ? "Sacado de Archivados en Dropi"
                              : "Archivado en Dropi"
                            : c.tipo === "crear"
                              ? `Publicada en Dropi con el ID ${r.nuevo ?? "—"}${r.aviso ? `. Aviso: ${r.aviso}` : ""}`
                              : c.tipo === "privatizar"
                                ? `Privatizada: producto privado ID ${r.nuevo ?? "—"} para ${c.privatizar ? quienesDe(c.privatizar) : "el dropshipper"}${r.aviso ? `. Aviso: ${r.aviso}` : ""}`
                                : c.tipo === "stock"
                                  ? `Stock en Dropi: ${r.antes ?? "—"} → ${r.stock ?? c.stock?.unidades ?? "—"} u.${r.aviso ? ` ${r.aviso}` : ""}`
                                  : c.tipo === "reserva"
                                    ? `${c.reserva?.unidades === 0 ? `Reserva quitada a ${c.reserva?.correo}` : `Reservadas ${c.reserva?.unidades ?? "—"} u. a ${c.reserva?.correo}`}${r.aviso ? `. Aviso: ${r.aviso}` : ""}`
                                    : "Cambiado en Dropi"
                      : (c.tipo === "crear" || c.tipo === "privatizar") && r.nuevo
                        ? `Se creó el ID ${r.nuevo} en Dropi, pero falló un paso: ${r.error ?? "sin detalle"} Se sigue desde ahí en el próximo «Aplicar en Dropi».`
                        : `No se pudo: ${r.error ?? "sin detalle"}`
                    : "Sin respuesta de Dropi"}
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {cerrar}
    </div>
  );
}

/** Lo que cambia un cambio pendiente: el nombre o la publicación, el precio y el ID de Dropi. */
function DetalleCambio({ c }: { c: CambioParaDropi }) {
  if (c.tipo === "archivar")
    return (
      <>
        <span className="font-medium">
          {c.restaurar ? "Sacar de Archivados" : "Archivar"}: {c.publicacion}
        </span>
        <span className="text-xs">{c.restaurar ? "Sale de Archivados en Dropi (el stock lo pones tú en Dropi)." : "Se archiva en Dropi tal como está (si tiene órdenes pendientes, Dropi no lo deja y se reintenta)."}</span>
        <span className="text-xs text-muted-foreground">ID {c.producto}</span>
      </>
    );
  if (c.tipo === "crear") {
    const d = c.datos;
    return (
      <>
        <span className="font-medium">Publicar en Dropi: {d?.nombre || c.publicacion}</span>
        <span className="text-xs tabular-nums">
          {d?.precio != null ? `${montoUrl(d.precio)} · ` : ""}
          {d ? `${d.fotos.length} fotos · ${d.bodegas.reduce((t, b) => t + b.unidades, 0)} unidades` : ""}
        </span>
        <span className="text-xs text-muted-foreground">{c.nuevo ? `Ya creado como ID ${c.nuevo}: sigue desde ahí` : "Producto nuevo: se crea en Dropi con sus fotos, garantías y stock"}</span>
      </>
    );
  }
  if (c.tipo === "privatizar") {
    const d = c.privatizar;
    return (
      <>
        <span className="font-medium">Privatizar: {c.publicacion}</span>
        <span className="text-xs tabular-nums">
          {d ? `A ${quienesDe(d)} · ${unidadesTotales(d).toLocaleString("es-PA")} u. · ${montoUrl(d.precio)} · «${d.nombre}»` : ""}
        </span>
        <span className="text-xs text-muted-foreground">
          ID {c.producto} (público){c.nuevo ? ` · ya creado el privado ID ${c.nuevo}: sigue desde ahí` : ": se crea el privado en Dropi, se le asigna el correo y se le sacan las unidades al público"}
        </span>
      </>
    );
  }
  if (c.tipo === "reserva") {
    const d = c.reserva;
    return (
      <>
        <span className="font-medium">
          Reserva por correo: {c.publicacion} · ID {c.producto}
        </span>
        <span className="text-xs tabular-nums">
          {d ? `${d.nombre ? `${d.nombre} · ` : ""}${d.correo}: ${d.unidades === 0 ? "quitar la reserva" : `${d.antes !== null ? `${d.antes.toLocaleString("es-PA")} → ` : ""}${d.unidades.toLocaleString("es-PA")} u. reservadas`}` : ""}
        </span>
        <span className="text-xs text-muted-foreground">Solo cambia lo reservado a ese correo; después se vuelve a leer en Dropi</span>
      </>
    );
  }
  if (c.tipo === "stock") {
    const d = c.stock;
    return (
      <>
        <span className="font-medium">
          Stock: {c.publicacion} · ID {c.producto}
        </span>
        <span className="text-xs tabular-nums">
          {d ? `${codigoBodega(d.bodega)}${d.nombreBodega ? ` · ${d.nombreBodega}` : ""}${textoVariacion(d)}: ${d.antes !== null ? `${d.antes.toLocaleString("es-PA")} → ` : ""}${d.unidades.toLocaleString("es-PA")} u. · «${d.concepto}»` : ""}
        </span>
        <span className="text-xs text-muted-foreground">ID {c.producto}: entrada o salida por la diferencia con lo que Dropi tenga en ese momento</span>
      </>
    );
  }
  if (c.tipo === "apagar" && c.devolver)
    return (
      <>
        <span className="font-medium">Quitar privatización: {c.publicacion}</span>
        <span className="text-xs">
          Sacarle el stock, quitar la privatización, devolver esas unidades al público (ID {c.devolver.publico}) y archivarlo. Si Dropi no deja archivar (órdenes pendientes), se reintenta en el próximo «Aplicar en
          Dropi».
        </span>
        <span className="text-xs text-muted-foreground">ID {c.producto}</span>
      </>
    );
  if (c.tipo === "apagar")
    return (
      <>
        <span className="font-medium">Apagar: {c.publicacion}</span>
        <span className="text-xs">Sacar todo el stock (concepto «stock»){c.quitarPrivados ? ", quitar la privatización" : ""} y archivar. Si Dropi no deja archivar (órdenes pendientes), se reintenta en el próximo «Aplicar en Dropi».</span>
        <span className="text-xs text-muted-foreground">ID {c.producto}</span>
      </>
    );
  if (c.tipo === "republicar")
    return (
      <>
        <span className="font-medium">{c.pack ? `Pack x${c.pack.pack} «${c.pack.nombre}»` : `Republicar${c.republicar ? " (bodega de Dropi)" : ""}`}: {c.publicacion}</span>
        <span className="text-xs">
          {c.pack
            ? `Un producto nuevo en Dropi con los datos y fotos de este, a ${c.precio != null ? c.precio.toLocaleString("es-PA", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "su precio"}, creado con ${c.pack.temporal} unidades temporales en nuestra bodega que enseguida se sacan (queda en 0). El ID ${c.producto} no se toca: sigue activo con su stock.`
            : c.republicar
            ? `Un producto nuevo en Dropi con los mismos datos y fotos, creado con ${c.republicar.temporal} unidades temporales en nuestra bodega que enseguida se sacan (queda en 0). El ID ${c.producto} no se toca: Dropi traslada su stock al nuevo.`
            : `Un producto nuevo en Dropi con los mismos datos, fotos y stock${c.sumar ? `, más ${c.sumar.sumar.toLocaleString("es-PA")} u. que llegaron en ${c.sumar.nombreBodega}` : ""}; el ID ${c.producto} queda archivado y sin stock.`}
        </span>
        <span className="text-xs text-muted-foreground">
          ID {c.producto}
          {c.nuevo ? ` · ya creado como ID ${c.nuevo}: sigue desde ahí` : ""}
        </span>
      </>
    );
  return (
    <>
      <span className="font-medium">{c.nombre ?? c.publicacion}</span>
      {(c.precio !== null || c.sugerido !== null) && (
        <span className="text-xs tabular-nums">
          {c.precio !== null && `Precio ${c.precioAntes !== null ? `${montoUrl(c.precioAntes)} → ` : ""}${montoUrl(c.precio)}`}
          {c.precio !== null && c.sugerido !== null && " · "}
          {c.sugerido !== null && `Sugerido ${c.sugeridoAntes !== null ? `${montoUrl(c.sugeridoAntes)} → ` : ""}${montoUrl(c.sugerido)}`}
        </span>
      )}
      {(c.descripcion || c.fotos.length > 0 || c.galeria) && (
        <span className="text-xs">
          {[
            c.descripcion ? "Descripción nueva" : "",
            c.fotos.length > 0 ? `${c.fotos.length} ${c.fotos.length === 1 ? "foto" : "fotos"} por subir` : "",
            c.galeria ? `Fotos nuevas en Dropi: quedan ${c.galeria.fotos.length}, la primera como principal` : "",
          ]
            .filter(Boolean)
            .join(" · ")}
        </span>
      )}
      <span className="text-xs text-muted-foreground">
        ID {c.producto}
        {c.guia ? ` · guía ${c.guia}` : ""}
        {c.nombre && c.publicacion && c.publicacion !== c.nombre ? ` · ${c.publicacion}` : ""}
      </span>
    </>
  );
}

/**
 * Los cambios que esperan para Dropi, cada uno con «Posponer». Todos vienen incluidos: «Aplicar todos en Dropi (N)» los manda de una
 * vez (pedido de Alcides, 25 oct 2026); si se pospone alguno, el botón manda solo el resto e «Incluir todos de nuevo» los vuelve a sumar.
 */
function ElegirCambios({ cambios, alAplicar, cerrar }: { cambios: CambioParaDropi[]; alAplicar: (elegidos: CambioParaDropi[], pospuestos: number) => void; cerrar: ReactNode }) {
  const [pospuestos, setPospuestos] = useState<Set<string>>(new Set());
  const elegidos = cambios.filter((c) => !pospuestos.has(c.id));
  const alternar = (id: string) =>
    setPospuestos((antes) => {
      const ahora = new Set(antes);
      if (ahora.has(id)) ahora.delete(id);
      else ahora.add(id);
      return ahora;
    });
  return (
    <div className="flex flex-col gap-3">
      <h2 className="m-0 text-sm font-semibold">
        {cambios.length === 1 ? "1 cambio para Dropi" : `${cambios.length} cambios para Dropi`}
        {pospuestos.size > 0 && <span className="font-normal text-muted-foreground"> · {pospuestos.size === 1 ? "1 pospuesto" : `${pospuestos.size} pospuestos`}</span>}
      </h2>
      <ul className="m-0 flex list-none flex-col divide-y divide-border rounded-lg border border-border bg-card p-0 text-sm">
        {cambios.map((c) => {
          const pospuesto = pospuestos.has(c.id);
          return (
            <li key={c.id} className="flex items-center gap-3 px-4 py-2.5">
              <div className={`flex min-w-0 flex-1 flex-col gap-0.5 ${pospuesto ? "opacity-60" : ""}`}>
                <DetalleCambio c={c} />
              </div>
              <button
                type="button"
                aria-pressed={pospuesto}
                aria-label={`${pospuesto ? "Incluir de nuevo" : "Posponer"}: ${c.tipo === "republicar" ? `${c.pack ? "pack x2 de" : "republicar"} ${c.publicacion}` : c.tipo === "archivar" ? `${c.restaurar ? "sacar de Archivados" : "archivar"} ${c.publicacion}` : c.tipo === "crear" ? `publicar ${c.datos?.nombre || c.publicacion}` : c.tipo === "privatizar" ? `privatizar ${c.publicacion} a ${c.privatizar?.dropshipper || c.privatizar?.correo}` : c.tipo === "stock" ? `stock de ${c.publicacion}` : c.tipo === "reserva" ? `reserva de ${c.publicacion} para ${c.reserva?.correo}` : (c.nombre ?? c.publicacion)}`}
                onClick={() => alternar(c.id)}
                className={`inline-flex min-h-9 shrink-0 items-center rounded-md border px-3 py-1.5 text-xs font-medium ${anilloFoco} ${pospuesto ? "border-foreground bg-accent text-foreground" : "border-border bg-card hover:bg-muted"}`}
              >
                {pospuesto ? "Pospuesto" : "Posponer"}
              </button>
            </li>
          );
        })}
      </ul>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={elegidos.length === 0}
          onClick={() => alAplicar(elegidos, pospuestos.size)}
          className={`inline-flex min-h-10 w-fit items-center rounded-md bg-foreground px-4 py-2 text-sm font-medium text-background disabled:opacity-40 ${anilloFoco}`}
        >
          {pospuestos.size === 0 ? `Aplicar todos en Dropi (${cambios.length})` : `Aplicar en Dropi${elegidos.length ? ` (${elegidos.length})` : ""}`}
        </button>
        {pospuestos.size > 0 && (
          <button type="button" onClick={() => setPospuestos(new Set())} className={`inline-flex min-h-10 w-fit items-center rounded-md border border-border bg-card px-4 py-2 text-sm font-medium hover:bg-muted ${anilloFoco}`}>
            Incluir todos de nuevo
          </button>
        )}
        {cerrar}
      </div>
    </div>
  );
}
