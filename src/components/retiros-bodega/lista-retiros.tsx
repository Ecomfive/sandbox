"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useSyncExternalStore, useTransition } from "react";
import { TablaDatos, type ColumnaTabla } from "@/components/tabla/tabla-datos";
import type { IconoComp } from "@/components/tabla/botones-vista";
import { Campo } from "@/components/ui/campo-ficha";
import { anilloFoco, fieldClass, labelClassSm } from "@/components/ui/field";
import { FechaHora } from "@/components/ui/fecha-hora";
import { FichaCrear } from "@/components/ui/ficha-crear";
import { Seccion } from "@/components/ui/seccion-ficha";
import { useToast } from "@/components/ui/toast";
import { editarRetiro, enlacesDeRetiro, enlacesDeTodoElRetiro, prepararSubidaRetiro, quitarArchivoRetiro, quitarRetiro, registrarRetiro } from "@/app/(app)/retiros-bodega/actions";
import { CalendarioIcon, EnvioIcon, FlechaArribaIcon, InventarioIcon } from "@/lib/nav-icons";
import { Tooltip } from "@/components/ui/tooltip";
import { Ventana } from "@/components/ui/ventana";
import { archivoAdmitido, BUCKET_RETIROS, etiquetaTipo, MAX_ARCHIVOS_RETIRO, MAX_NOTA, MAX_TITULO, TIPOS_RETIRO } from "@/lib/retiros-bodega/reglas";
import { supabase } from "@/lib/supabase/client";
import type { DefTabla } from "@/lib/tabla/motor";
import type { NombreFilas } from "@/lib/tabla/pie";

export interface FilaRetiro {
  id: string;
  numero: number;
  tipo: string;
  titulo: string | null;
  nota: string | null;
  /** El día del retiro (AAAA-MM-DD), si se puso. */
  fecha: string | null;
  archivoNombre: string;
  archivoTipo: "pdf" | "imagen";
  /** Los demás archivos del retiro (el principal es el de arriba). */
  archivosExtra: { id: string; nombre: string; tipo: "pdf" | "imagen" }[];
  creadoPor: string | null;
  creadoEn: string;
  /** Editar y quitar. */
  puedeCambiar: boolean;
}

const num = (n: number) => `RET-${String(n).padStart(4, "0")}`;
const dia = (f: string) => new Date(`${f}T12:00:00Z`).toLocaleDateString("es-PA", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

const BOTON = `inline-flex min-h-8 cursor-pointer items-center rounded-md border border-border-control bg-card px-2.5 text-xs font-semibold hover:bg-muted disabled:opacity-50 ${anilloFoco}`;

/** Ver y descargar un archivo del retiro (el principal o, con `archivoId`, uno de los agregados). El enlace se pide al pulsar: vale una hora. */
function useAbrirArchivo(retiroId: string) {
  const { mostrarToast } = useToast();
  const [trabajando, empezar] = useTransition();
  const abrir = (como: "ver" | "descargar", archivoId?: string) => {
    // La pestaña se abre antes de pedir el enlace: después de una espera el navegador la bloquearía.
    const ventana = como === "ver" ? window.open("", "_blank") : null;
    empezar(async () => {
      const r = await enlacesDeRetiro(retiroId, archivoId).catch(() => ({ error: "No se pudo abrir el archivo." }));
      if ("error" in r) {
        ventana?.close();
        return mostrarToast(r.error, "destructive");
      }
      if (como === "ver" && ventana) {
        ventana.opener = null;
        ventana.location.href = r.ver;
      } else window.location.href = r.descargar;
    });
  };
  return { abrir, trabajando };
}

/** Una foto pasada a JPEG, ya enderezada (las del celular vienen giradas con una marca que el PDF no entiende) y sin pasar de 2200 puntos de lado. */
async function fotoComoJpeg(foto: Blob): Promise<Uint8Array> {
  const imagen = await createImageBitmap(foto, { imageOrientation: "from-image" });
  const escala = Math.min(1, 2200 / Math.max(imagen.width, imagen.height));
  const lienzo = document.createElement("canvas");
  lienzo.width = Math.max(1, Math.round(imagen.width * escala));
  lienzo.height = Math.max(1, Math.round(imagen.height * escala));
  const pincel = lienzo.getContext("2d")!;
  // Lo transparente queda blanco, no negro.
  pincel.fillStyle = "#fff";
  pincel.fillRect(0, 0, lienzo.width, lienzo.height);
  pincel.drawImage(imagen, 0, 0, lienzo.width, lienzo.height);
  imagen.close();
  const jpeg = await new Promise<Blob | null>((listo) => lienzo.toBlob(listo, "image/jpeg", 0.9));
  if (!jpeg) throw new Error("No se pudo convertir la imagen.");
  return new Uint8Array(await jpeg.arrayBuffer());
}

/**
 * «Ver todos seguidos» y «Descargar todo»: arma en el navegador un solo PDF con todos los archivos del retiro (28 dic 2026). «Ver» lo muestra dentro de una ventana de la app (29 dic 2026): la
 * pestaña nueva con el PDF unido se quedaba en «Juntando los archivos…» y el navegador lo descargaba en vez de mostrarlo.
 */
function useTodoElRetiro(f: FilaRetiro) {
  const { mostrarToast } = useToast();
  const [armando, setArmando] = useState<"ver" | "descargar" | null>(null);
  const [avance, setAvance] = useState<{ hechos: number; total: number } | null>(null);
  const [vista, setVista] = useState<string | null>(null);
  const vistaRef = useRef<string | null>(null);
  const soltarVista = () => {
    if (vistaRef.current) URL.revokeObjectURL(vistaRef.current);
    vistaRef.current = null;
    setVista(null);
  };
  const armar = async (como: "ver" | "descargar") => {
    if (armando) return;
    setArmando(como);
    setAvance(null);
    try {
      const r = await enlacesDeTodoElRetiro(f.id);
      if ("error" in r) throw new Error(r.error);
      const { unirEnPdf } = await import("@/lib/retiros-bodega/unir-pdf");
      const sinBajar: string[] = [];
      const total = r.archivos.length;
      setAvance({ hechos: 0, total });
      const leidos: ({ nombre: string; tipo: "pdf" | "imagen"; bytes: Uint8Array } | null)[] = [];
      // De a tres: las fotos del celular pesan y convertirlas todas a la vez traba el navegador; así además se ve cuánto falta.
      for (let i = 0; i < total; i += 3) {
        const tanda = r.archivos.slice(i, i + 3);
        leidos.push(
          ...(await Promise.all(
            tanda.map(async (a) => {
              try {
                const respuesta = await fetch(a.url);
                if (!respuesta.ok) throw new Error();
                const blob = await respuesta.blob();
                return { nombre: a.nombre, tipo: a.tipo, bytes: a.tipo === "pdf" ? new Uint8Array(await blob.arrayBuffer()) : await fotoComoJpeg(blob) };
              } catch {
                sinBajar.push(a.nombre);
                return null;
              }
            }),
          )),
        );
        setAvance({ hechos: Math.min(total, i + tanda.length), total });
      }
      const unido = await unirEnPdf(leidos.filter((x) => x !== null));
      const fallidos = [...sinBajar, ...unido.fallidos];
      if (!unido.paginas) throw new Error("No se pudo leer ninguno de los archivos: ábrelos uno por uno.");
      if (fallidos.length) mostrarToast(`Quedó por fuera: ${fallidos.join(", ")}. Ábrelo aparte con «Ver».`, "destructive");
      const url = URL.createObjectURL(new Blob([unido.bytes as BlobPart], { type: "application/pdf" }));
      if (como === "ver") {
        if (vistaRef.current) URL.revokeObjectURL(vistaRef.current);
        vistaRef.current = url;
        setVista(url);
      } else {
        const enlace = document.createElement("a");
        enlace.href = url;
        enlace.download = `${num(f.numero)}_todos.pdf`;
        document.body.appendChild(enlace);
        enlace.click();
        enlace.remove();
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
      }
    } catch (e) {
      mostrarToast(e instanceof Error && e.message ? e.message : "No se pudieron juntar los archivos.", "destructive");
    } finally {
      setArmando(null);
      setAvance(null);
    }
  };
  return { armar, armando, avance, vista, soltarVista };
}

/** Todos los archivos de un retiro con varios: juntos (verlos seguidos o descargarlos de una vez) y cada uno con su Ver y su Descargar. */
function ArchivosDelRetiro({ f }: { f: FilaRetiro }) {
  const [abierto, setAbierto] = useState(false);
  const { abrir, trabajando } = useAbrirArchivo(f.id);
  const { armar, armando, avance, vista, soltarVista } = useTodoElRetiro(f);
  const textoJuntando = avance ? `Juntando ${avance.hechos} de ${avance.total}…` : "Juntando…";
  const todos = [{ id: undefined as string | undefined, nombre: f.archivoNombre, tipo: f.archivoTipo }, ...f.archivosExtra.map((a) => ({ id: a.id as string | undefined, nombre: a.nombre, tipo: a.tipo }))];
  return (
    <>
      <button type="button" onClick={() => setAbierto(true)} aria-label={`Ver los ${todos.length} archivos de ${num(f.numero)}`} className={BOTON}>
        Archivos ({todos.length})
      </button>
      <Ventana abierto={vista !== null} alCerrar={soltarVista} titulo={`Todos los archivos de ${num(f.numero)}`} ancho="xl" encima>
        {vista ? (
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <a href={vista} download={`${num(f.numero)}_todos.pdf`} className={BOTON}>
                Descargar este PDF
              </a>
              <a href={vista} target="_blank" rel="noopener" className={BOTON}>
                Abrir en otra pestaña
              </a>
            </div>
            <iframe title={`Todos los archivos de ${num(f.numero)}, seguidos`} src={vista} className="h-[70vh] w-full rounded-md border border-border bg-card" />
          </div>
        ) : null}
      </Ventana>
      <Ventana abierto={abierto} alCerrar={() => setAbierto(false)} titulo={`Archivos de ${num(f.numero)}`} ancho="md">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <button type="button" disabled={armando !== null} onClick={() => armar("ver")} className={`${BOTON} !border-primario !bg-primario text-white`}>
            {armando === "ver" ? textoJuntando : "Ver todos seguidos"}
          </button>
          <button type="button" disabled={armando !== null} onClick={() => armar("descargar")} className={BOTON}>
            {armando === "descargar" ? textoJuntando : "Descargar todo en un PDF"}
          </button>
        </div>
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {todos.map((a) => (
            <li key={a.id ?? "principal"} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-2">
              <span className="flex min-w-0 flex-col leading-tight">
                <span className="truncate text-sm font-medium" title={a.nombre}>{a.nombre}</span>
                <span className="text-[11px] text-muted-foreground">{a.tipo === "pdf" ? "PDF" : "Imagen"}</span>
              </span>
              <span className="flex items-center gap-1.5">
                <button type="button" disabled={trabajando} onClick={() => abrir("ver", a.id)} aria-label={`Ver ${a.nombre}`} className={BOTON}>
                  Ver
                </button>
                <button type="button" disabled={trabajando} onClick={() => abrir("descargar", a.id)} aria-label={`Descargar ${a.nombre}`} className={BOTON}>
                  Descargar
                </button>
              </span>
            </li>
          ))}
        </ul>
      </Ventana>
    </>
  );
}

/** Ver, descargar y (si puede) editar y quitar. Con varios archivos, «Archivos (N)» los lista todos. */
function Acciones({ f, desdeDespacho }: { f: FilaRetiro; desdeDespacho: boolean }) {
  const { mostrarToast } = useToast();
  const router = useRouter();
  const [trabajando, empezar] = useTransition();
  const [confirmando, setConfirmando] = useState(false);
  const { abrir, trabajando: abriendo } = useAbrirArchivo(f.id);
  const boton = BOTON;
  return (
    <span className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
      {f.archivosExtra.length ? (
        <ArchivosDelRetiro f={f} />
      ) : (
        <>
          <button type="button" disabled={abriendo} onClick={() => abrir("ver")} aria-label={`Ver ${num(f.numero)}`} className={boton}>
            Ver
          </button>
          <button type="button" disabled={abriendo} onClick={() => abrir("descargar")} aria-label={`Descargar ${num(f.numero)}`} className={boton}>
            Descargar
          </button>
        </>
      )}
      {f.puedeCambiar && !confirmando && <SubirMasArchivos f={f} desdeDespacho={desdeDespacho} clase={boton} />}
      {f.puedeCambiar && !confirmando && <EditarRetiro f={f} desdeDespacho={desdeDespacho} clase={boton} />}
      {f.puedeCambiar &&
        (confirmando ? (
          <>
            <button
              type="button"
              disabled={trabajando}
              onClick={() =>
                empezar(async () => {
                  const r = await quitarRetiro(f.id).catch(() => ({ error: "No se pudo quitar." }));
                  if ("error" in r) mostrarToast(r.error, "destructive");
                  else mostrarToast("Retiro quitado");
                  setConfirmando(false);
                  router.refresh();
                })
              }
              className={`${boton} !border-destructive text-destructive`}
            >
              Sí, quitar
            </button>
            <button type="button" onClick={() => setConfirmando(false)} className={boton}>
              No
            </button>
          </>
        ) : (
          <button type="button" onClick={() => setConfirmando(true)} aria-label={`Quitar ${num(f.numero)}`} className={boton}>
            Quitar
          </button>
        ))}
    </span>
  );
}

/** Un archivo agregado al retiro, dentro de «Editar»: se puede quitar (el principal se cambia con el campo de arriba). */
function ArchivoExtraEditable({ retiroId, archivo }: { retiroId: string; archivo: FilaRetiro["archivosExtra"][number] }) {
  const router = useRouter();
  const { mostrarToast } = useToast();
  const [quitando, empezar] = useTransition();
  return (
    <li className="flex items-center justify-between gap-2 text-xs">
      <span className="min-w-0 truncate" title={archivo.nombre}>{archivo.nombre}</span>
      <button
        type="button"
        disabled={quitando}
        aria-label={`Quitar el archivo ${archivo.nombre}`}
        onClick={() =>
          empezar(async () => {
            const r = await quitarArchivoRetiro(retiroId, archivo.id).catch(() => ({ error: "No se pudo quitar el archivo." }));
            if ("error" in r) mostrarToast(r.error, "destructive");
            else router.refresh();
          })
        }
        className={`${BOTON} shrink-0`}
      >
        Quitar
      </button>
    </li>
  );
}

/** Subir más archivos a un retiro que ya existe: solo piden los archivos; los datos y los archivos que ya tiene no se tocan (28 dic 2026, pedido de Jhokser). */
function SubirMasArchivos({ f, desdeDespacho, clase }: { f: FilaRetiro; desdeDespacho: boolean; clase: string }) {
  const router = useRouter();
  const cupo = MAX_ARCHIVOS_RETIRO - 1 - f.archivosExtra.length;
  return (
    <FichaCrear
      titulo={`Más archivos en ${num(f.numero)}`}
      etiquetaCrear="Subir archivos"
      mensajeExito="Archivos agregados"
      action={(datos) => guardarMasArchivos(f, datos, desdeDespacho)}
      alGuardar={() => router.refresh()}
      boton={(abrir) => (
        <button type="button" onClick={abrir} aria-label={`Subir más archivos a ${num(f.numero)}`} disabled={cupo <= 0} className={clase}>
          + Archivos
        </button>
      )}
    >
      {({ faltante, invalido }) => (
        <Seccion icono={InventarioIcon} titulo="Archivos del retiro">
          <div className="flex min-w-0 flex-col gap-1">
            <span className={labelClassSm}>Ya tiene</span>
            <ul aria-label="Archivos que ya tiene el retiro" className="m-0 flex list-none flex-col gap-1 p-0 text-xs">
              <li className="min-w-0 truncate" title={f.archivoNombre}>{f.archivoNombre}</li>
              {f.archivosExtra.map((a) => (
                <li key={a.id} className="min-w-0 truncate" title={a.nombre}>{a.nombre}</li>
              ))}
            </ul>
          </div>
          <Campo etiqueta="Subir más archivos" id="campo-mas-subir" obligatorio faltante={faltante}>
            <input id="campo-mas-subir" name="mas" type="file" required multiple data-enfocar accept="application/pdf,image/*" aria-invalid={invalido("campo-mas-subir")} className={`${fieldClass} w-full`} />
          </Campo>
        </Seccion>
      )}
    </FichaCrear>
  );
}

/** La ficha para corregir un retiro ya subido: viene llena; el archivo solo se toca si se elige otro. */
function EditarRetiro({ f, desdeDespacho, clase }: { f: FilaRetiro; desdeDespacho: boolean; clase: string }) {
  const router = useRouter();
  return (
    <FichaCrear
      titulo={`Editar ${num(f.numero)}`}
      etiquetaCrear="Guardar cambios"
      mensajeExito="Cambios guardados"
      action={(datos) => guardarCambios(f.id, datos, desdeDespacho)}
      alGuardar={() => router.refresh()}
      boton={(abrir) => (
        <button type="button" onClick={abrir} aria-label={`Editar ${num(f.numero)}`} className={clase}>
          Editar
        </button>
      )}
    >
      {({ faltante, invalido }) => (
        <Seccion icono={InventarioIcon} titulo="Orden de retiro">
          <Campo etiqueta="De dónde" id="campo-tipo-editar" obligatorio faltante={faltante}>
            <select id="campo-tipo-editar" name="tipo" required data-enfocar defaultValue={f.tipo} aria-invalid={invalido("campo-tipo-editar")} className={`${fieldClass} w-full`}>
              {TIPOS_RETIRO.map((t) => (
                <option key={t.valor} value={t.valor}>{t.etiqueta}</option>
              ))}
            </select>
          </Campo>
          <div className="flex min-w-0 flex-col gap-1">
            <span className={labelClassSm}>Archivos del retiro</span>
            <ul aria-label="Archivos del retiro" className="m-0 flex list-none flex-col gap-1.5 p-0">
              <li className="flex items-center justify-between gap-2 text-xs">
                <span className="min-w-0 truncate" title={f.archivoNombre}>{f.archivoNombre}</span>
                <span className="shrink-0 text-muted-foreground">Principal</span>
              </li>
              {f.archivosExtra.map((a) => (
                <ArchivoExtraEditable key={a.id} retiroId={f.id} archivo={a} />
              ))}
            </ul>
          </div>
          <Campo etiqueta="Subir más archivos (opcional)" id="campo-mas-editar">
            <input id="campo-mas-editar" name="mas" type="file" multiple accept="application/pdf,image/*" className={`${fieldClass} w-full`} />
          </Campo>
          <details className="text-sm">
            <summary className={`cursor-pointer text-xs font-semibold ${anilloFoco}`}>Reemplazar el archivo principal</summary>
            <div className="mt-2">
              <Campo etiqueta="Otro PDF o imagen" id="campo-archivo-editar">
                <input id="campo-archivo-editar" name="archivo" type="file" accept="application/pdf,image/*" className={`${fieldClass} w-full`} />
              </Campo>
            </div>
          </details>
          <Campo etiqueta="Título (opcional)" id="campo-titulo-editar">
            <input id="campo-titulo-editar" name="titulo" type="text" maxLength={MAX_TITULO} autoComplete="off" defaultValue={f.titulo ?? ""} className={`${fieldClass} w-full`} />
          </Campo>
          <Campo etiqueta="Fecha del retiro (opcional)" id="campo-fecha-editar">
            <input id="campo-fecha-editar" name="fecha" type="date" defaultValue={f.fecha ?? ""} className={`${fieldClass} w-full`} />
          </Campo>
          <Campo etiqueta={desdeDespacho ? "Nota para inventario (opcional)" : "Nota para despacho (opcional)"} id="campo-nota-editar">
            <textarea id="campo-nota-editar" name="nota" rows={2} maxLength={MAX_NOTA} defaultValue={f.nota ?? ""} className={`${fieldClass} w-full resize-y`} />
          </Campo>
        </Seccion>
      )}
    </FichaCrear>
  );
}

/** El orden por fecha de la lista (más recientes primero por omisión), que cada persona deja a su gusto en su navegador. */
type OrdenFecha = "desc" | "asc";
const CLAVE_ORDEN = "retiros-bodega-orden-fecha-v1";
const oyentes = new Set<() => void>();
/** Si el navegador no deja guardar, el orden elegido dura lo que la página siga abierta. */
let memoria: OrdenFecha | null = null;
const leerOrden = (): OrdenFecha => {
  try {
    return localStorage.getItem(CLAVE_ORDEN) === "asc" ? "asc" : "desc";
  } catch {
    return "desc";
  }
};
function cambiarOrden(o: OrdenFecha) {
  try {
    localStorage.setItem(CLAVE_ORDEN, o);
  } catch {
    memoria = o;
  }
  oyentes.forEach((f) => f());
}
const suscribir = (f: () => void) => {
  oyentes.add(f);
  return () => void oyentes.delete(f);
};
const ordenActual = (): OrdenFecha => memoria ?? leerOrden();
function useOrdenFecha(): OrdenFecha {
  return useSyncExternalStore(suscribir, ordenActual, () => "desc");
}

/** «Fecha» con su flecha: la flecha hacia abajo es de lo más reciente a lo más antiguo; al pulsarla se invierte. */
function EncabezadoFecha() {
  const orden = useOrdenFecha();
  const reciente = orden === "desc";
  return (
    <Tooltip texto={reciente ? "Más recientes primero" : "Más antiguos primero"}>
      <button
        type="button"
        onClick={() => cambiarOrden(reciente ? "asc" : "desc")}
        aria-label={`Fecha: ${reciente ? "más recientes primero" : "más antiguos primero"}. Pulsa para invertir el orden`}
        className={`-mx-1 inline-flex min-h-8 items-center gap-1 rounded px-1 uppercase hover:bg-muted ${anilloFoco}`}
      >
        Fecha
        <FlechaArribaIcon aria-hidden="true" className={`h-3.5 w-3.5 shrink-0 ${reciente ? "rotate-180" : ""}`} />
      </button>
    </Tooltip>
  );
}

const columnas = (desdeDespacho: boolean): ColumnaTabla<FilaRetiro>[] => [
  { id: "numero", label: "Retiro", ocultable: false, clase: "font-semibold text-primario whitespace-nowrap", render: (f) => num(f.numero) },
  {
    id: "fecha",
    label: "Fecha",
    encabezado: <EncabezadoFecha />,
    ocultable: true,
    clase: "whitespace-nowrap",
    render: (f) => (f.fecha ? dia(f.fecha) : <span className="text-muted-foreground">Subido <FechaHora iso={f.creadoEn} /></span>),
  },
  { id: "tipo", label: "De", ocultable: true, clase: "whitespace-nowrap", render: (f) => etiquetaTipo(f.tipo) },
  {
    id: "detalle",
    label: "Detalle",
    ocultable: true,
    render: (f) => (
      <span className="flex max-w-[22rem] flex-col leading-tight">
        <span className="truncate font-medium" title={f.titulo ?? undefined}>{f.titulo ?? "Sin título"}</span>
        {f.nota && <span className="truncate text-[11px] text-muted-foreground" title={f.nota}>{f.nota}</span>}
      </span>
    ),
  },
  {
    id: "archivo",
    label: "Archivo",
    ocultable: true,
    render: (f) => (
      <span className="flex max-w-[14rem] flex-col leading-tight">
        <span className="truncate" title={f.archivoNombre}>{f.archivoNombre}</span>
        <span className="text-[11px] text-muted-foreground">
          {f.archivoTipo === "pdf" ? "PDF" : "Imagen"}
          {f.archivosExtra.length > 0 && ` · +${f.archivosExtra.length} ${f.archivosExtra.length === 1 ? "archivo más" : "archivos más"}`}
        </span>
      </span>
    ),
  },
  { id: "por", label: "Lo subió", ocultable: true, clase: "whitespace-nowrap text-muted-foreground", render: (f) => f.creadoPor ?? "—" },
  { id: "acciones", label: "Archivo", ocultable: false, render: (f) => <Acciones f={f} desdeDespacho={desdeDespacho} /> },
];

const DEF: DefTabla<FilaRetiro> = {
  clave: "retiros-bodega",
  campos: [
    { id: "buscar", etiqueta: "Buscar", tipo: "texto", sinCsv: true, valor: (f) => [num(f.numero), f.titulo, f.nota, f.archivoNombre, ...f.archivosExtra.map((a) => a.nombre), f.creadoPor].filter(Boolean).join(" ") },
    { id: "tipo", etiqueta: "De", tipo: "seleccion", valores: (f) => [f.tipo], opciones: () => TIPOS_RETIRO.map((t) => ({ valor: t.valor, etiqueta: t.etiqueta })), agrupable: true },
    { id: "fecha", etiqueta: "Fecha del retiro", tipo: "fecha", valor: (f) => f.fecha },
  ],
};
const ICONOS: Record<string, IconoComp> = { tipo: EnvioIcon, fecha: CalendarioIcon };
const NOMBRE: NombreFilas = { singular: "retiro", plural: "retiros" };

/** Sube un archivo directo al almacén con un permiso firmado (el servidor lo revisa después por su contenido). */
async function subirArchivo(archivo: File): Promise<{ ruta: string } | { error: string }> {
  if (!archivoAdmitido(archivo)) return { error: "Tiene que ser un PDF o una imagen de hasta 15 MB." };
  const permiso = await prepararSubidaRetiro(archivo.name);
  if ("error" in permiso) return permiso;
  const { error } = await supabase.storage.from(BUCKET_RETIROS).uploadToSignedUrl(permiso.ruta, permiso.token, archivo, { contentType: archivo.type || undefined });
  if (error) return { error: "No se pudo subir el archivo. Revisa la conexión e inténtalo de nuevo." };
  return { ruta: permiso.ruta };
}

/** Los archivos elegidos en un campo del formulario (puede traer varios). */
const elegidos = (datos: FormData, campo: string): File[] => datos.getAll(campo).filter((a): a is File => a instanceof File && a.size > 0);

/** Sube varios archivos uno tras otro; se detiene en el primero que falle y dice cuál. */
async function subirVarios(archivos: File[]): Promise<{ subidos: { ruta: string; nombre: string }[] } | { error: string }> {
  const subidos: { ruta: string; nombre: string }[] = [];
  for (const a of archivos) {
    const s = await subirArchivo(a);
    if ("error" in s) return { error: archivos.length > 1 ? `${a.name}: ${s.error}` : s.error };
    subidos.push({ ruta: s.ruta, nombre: a.name });
  }
  return { subidos };
}

/** Sube los archivos y después registra el retiro: el primero es el principal y los demás van con él. */
async function subir(datos: FormData, desdeDespacho: boolean): Promise<{ error?: string }> {
  const archivos = elegidos(datos, "archivo");
  if (!archivos.length) return { error: "Elige el PDF o la imagen de la orden." };
  if (archivos.length > MAX_ARCHIVOS_RETIRO) return { error: `Elige hasta ${MAX_ARCHIVOS_RETIRO} archivos por retiro.` };
  const s = await subirVarios(archivos);
  if ("error" in s) return s;
  const [principal, ...extras] = s.subidos;
  const r = await registrarRetiro({ ruta: principal.ruta, nombre: principal.nombre, extras, tipo: datos.get("tipo"), titulo: datos.get("titulo"), fecha: datos.get("fecha"), nota: datos.get("nota"), desdeDespacho });
  return "error" in r ? { error: r.error } : {};
}

/** Suma archivos a un retiro que ya existe, con sus datos tal como están. */
async function guardarMasArchivos(f: FilaRetiro, datos: FormData, desdeDespacho: boolean): Promise<{ error?: string }> {
  const elegidosMas = elegidos(datos, "mas");
  if (!elegidosMas.length) return { error: "Elige al menos un archivo." };
  if (f.archivosExtra.length + elegidosMas.length > MAX_ARCHIVOS_RETIRO - 1) return { error: `Un retiro tiene hasta ${MAX_ARCHIVOS_RETIRO} archivos: le caben ${Math.max(0, MAX_ARCHIVOS_RETIRO - 1 - f.archivosExtra.length)} más.` };
  const m = await subirVarios(elegidosMas);
  if ("error" in m) return m;
  const r = await editarRetiro({ id: f.id, tipo: f.tipo, titulo: f.titulo, fecha: f.fecha, nota: f.nota, mas: m.subidos, desdeDespacho });
  return "error" in r ? { error: r.error } : {};
}

/** Guarda la edición de un retiro; el archivo principal solo se sube si se eligió otro, y los archivos nuevos se suman a los que ya tiene. */
async function guardarCambios(id: string, datos: FormData, desdeDespacho: boolean): Promise<{ error?: string }> {
  const archivo = elegidos(datos, "archivo")[0] ?? null;
  const masElegidos = elegidos(datos, "mas");
  const s = archivo ? await subirArchivo(archivo) : null;
  if (s && "error" in s) return s;
  const m = await subirVarios(masElegidos);
  if ("error" in m) return m;
  const r = await editarRetiro({ id, tipo: datos.get("tipo"), titulo: datos.get("titulo"), fecha: datos.get("fecha"), nota: datos.get("nota"), ruta: s?.ruta, nombre: archivo?.name, mas: m.subidos, desdeDespacho });
  return "error" in r ? { error: r.error } : {};
}

/**
 * Retiros de bodega (11 dic 2026, pedido de Jhokser): cualquiera de los dos lados sube la orden (PDF o imagen) de lo que va a mandar y el otro la ve y la descarga, sin
 * mandarla por WhatsApp. Es solo la orden: no mueve inventario.
 */
export function ListaRetiros({ filas, puedeSubir, desdeDespacho }: { filas: FilaRetiro[]; puedeSubir: boolean; desdeDespacho: boolean }) {
  const router = useRouter();
  const orden = useOrdenFecha();
  // La fecha de la columna «Fecha»: la del retiro o, si no la trae, la de subida; a igual fecha, por número.
  const ordenadas = [...filas].sort((a, b) => {
    const diaDe = (f: FilaRetiro) => f.fecha ?? f.creadoEn.slice(0, 10);
    const r = diaDe(a).localeCompare(diaDe(b)) || a.numero - b.numero;
    return orden === "desc" ? -r : r;
  });
  return (
    <TablaDatos
      def={DEF}
      filas={ordenadas}
      columnas={columnas(desdeDespacho)}
      iconos={ICONOS}
      nombre={NOMBRE}
      claveFila={(f) => f.id}
      ariaLabel="Retiros de bodega"
      anchoMinimo="56rem"
      aspecto="lista"
      densa
      encabezadoMayusculas
      vacio={puedeSubir ? "Todavía no hay retiros. Pulsa «Agregar» para subir la orden." : "Todavía no hay retiros."}
      accionPrincipal={
        puedeSubir ? (
          <FichaCrear titulo="Subir un retiro" etiquetaCrear="Subir retiro" action={(datos) => subir(datos, desdeDespacho)} mensajeExito="Retiro subido" alGuardar={() => router.refresh()}>
            {({ faltante, invalido }) => (
              <Seccion icono={InventarioIcon} titulo="Orden de retiro">
                <Campo etiqueta="De dónde" id="campo-tipo-retiro" obligatorio faltante={faltante}>
                  <select id="campo-tipo-retiro" name="tipo" required data-enfocar defaultValue="" aria-invalid={invalido("campo-tipo-retiro")} className={`${fieldClass} w-full`}>
                    <option value="" disabled>Elige una opción</option>
                    {TIPOS_RETIRO.map((t) => (
                      <option key={t.valor} value={t.valor}>{t.etiqueta}</option>
                    ))}
                  </select>
                </Campo>
                <Campo etiqueta="PDF o imágenes de la orden" id="campo-archivo-retiro" obligatorio faltante={faltante}>
                  <input id="campo-archivo-retiro" name="archivo" type="file" required multiple accept="application/pdf,image/*" aria-invalid={invalido("campo-archivo-retiro")} className={`${fieldClass} w-full`} />
                </Campo>
                <Campo etiqueta="Título (opcional)" id="campo-titulo-retiro">
                  <input id="campo-titulo-retiro" name="titulo" type="text" maxLength={MAX_TITULO} autoComplete="off" placeholder="Ej.: Retiro de la semana del 15" className={`${fieldClass} w-full`} />
                </Campo>
                <Campo etiqueta="Fecha del retiro (opcional)" id="campo-fecha-retiro">
                  <input id="campo-fecha-retiro" name="fecha" type="date" className={`${fieldClass} w-full`} />
                </Campo>
                <Campo etiqueta={desdeDespacho ? "Nota para inventario (opcional)" : "Nota para despacho (opcional)"} id="campo-nota-retiro">
                  <textarea id="campo-nota-retiro" name="nota" rows={2} maxLength={MAX_NOTA} placeholder="Ej.: Son 12 cajas; preguntar por Luis" className={`${fieldClass} w-full resize-y`} />
                </Campo>
              </Seccion>
            )}
          </FichaCrear>
        ) : undefined
      }
    />
  );
}
