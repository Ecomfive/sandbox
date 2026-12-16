"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  prepararFotosCuantoHay,
  quitarFotoCuantoHay,
  registrarFotosCuantoHay,
  responderCuantoHay,
} from "@/app/(app)/inventario-pedidos-despacho/cuanto-hay/actions";
import { anilloFoco, fieldClass } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { supabase } from "@/lib/supabase/client";
import {
  BUCKET_FOTOS_CUANTO_HAY,
  MAX_FOTOS_POR_PEDIDO,
  MAX_FOTOS_POR_SUBIDA,
  archivoAdmitido,
  cuandoCorto,
  cuantosArchivos,
  type PreguntaCuantoHay,
  agruparVariantes,
  ordenarVariantes,
  partesVariante,
} from "@/lib/cuanto-hay/reglas";
import { ArchivosReales } from "./archivos-reales";
import { Observaciones } from "./observaciones";
import { AvisoDescuadre } from "./aviso-descuadre";
import type { AlcanceInventario } from "@/lib/permisos/inventario";

/**
 * Una fila: quién pidió (su nombre y, debajo, cuándo), la cantidad en su propia columna con «Responder» al lado (en Respondidas, la cantidad dada
 * y se puede corregir) y quién respondió en otra columna (19 nov 2026, pedido de Hernán: que se vea claro quién pidió y el número solo).
 */
function Fila({
  p,
  puedeResponder,
  ahora,
  alcance,
}: {
  p: PreguntaCuantoHay;
  puedeResponder: boolean;
  ahora: Date;
  alcance: AlcanceInventario;
}) {
  const router = useRouter();
  const { mostrarToast } = useToast();
  const [cantidad, setCantidad] = useState(
    p.cantidad === null ? "" : String(p.cantidad),
  );
  const [enviando, iniciar] = useTransition();
  // Con variantes (1 dic 2026): una cantidad por variante; el total se calcula.
  const conVariantes = p.variantes.length > 0;
  const [porVariante, setPorVariante] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      p.variantes.map((v) => [
        v.skuId,
        v.cantidad === null ? "" : String(v.cantidad),
      ]),
    ),
  );
  const [verVariantes, setVerVariantes] = useState(false);
  const totalVariantes = p.variantes.reduce(
    (s, v) => s + (Number(porVariante[v.skuId]) || 0),
    0,
  );
  const variantesCompletas = p.variantes.every((v) =>
    /^\d+$/.test((porVariante[v.skuId] ?? "").trim()),
  );
  const responder = () =>
    iniciar(async () => {
      const r = await responderCuantoHay(
        p.id,
        cantidad,
        conVariantes
          ? p.variantes.map((v) => ({
              skuId: v.skuId,
              cantidad: (porVariante[v.skuId] ?? "").trim(),
            }))
          : undefined,
      ).catch(() => ({ error: "No se pudo guardar la respuesta." }));
      if ("error" in r) return mostrarToast(r.error, "destructive");
      mostrarToast(
        `Listo: le llegó a ${p.pedidoPorNombre ?? "quien preguntó"}.${r.inventario?.ok ? ` ${r.inventario.texto}` : ""}`,
      );
      // Si el inventario no se pudo ajustar, se avisa aparte: la respuesta ya se guardó.
      if (r.inventario && !r.inventario.ok)
        mostrarToast(r.inventario.texto, "destructive");
      setVerVariantes(false);
      router.refresh();
    });
  const cambio =
    p.cantidad === null
      ? cantidad.trim() !== ""
      : cantidad.trim() !== String(p.cantidad);
  return (
    <>
      <tr className="border-b-0">
        <td className="px-4 py-2 font-medium">{p.producto}</td>
        <td className="px-2 py-2 text-muted-foreground">{p.nota ?? "—"}</td>
        <td className="px-2 py-2">
          <span className="flex flex-col leading-tight">
            <span className="font-semibold">{p.pedidoPorNombre ?? "—"}</span>
            <span className="text-xs text-muted-foreground">
              {cuandoCorto(p.creadoEn, ahora)}
            </span>
          </span>
        </td>
        <td className="px-2 py-2">
          {conVariantes ? (
            <div className="flex flex-wrap items-center gap-2">
              {p.cantidad !== null && (
                <span className="text-base font-bold tabular-nums">
                  {p.cantidad.toLocaleString("es-PA")}
                </span>
              )}
              {puedeResponder ? (
                <button
                  type="button"
                  onClick={() => setVerVariantes((x) => !x)}
                  aria-expanded={verVariantes}
                  className={`inline-flex min-h-9 items-center rounded-md px-3 text-sm font-semibold ${p.cantidad === null ? "bg-primario text-white" : "border border-primario/40 text-primario hover:bg-primario-suave"} ${anilloFoco}`}
                >
                  {p.cantidad === null
                    ? `Responder por variante (${p.variantes.length})`
                    : "Corregir por variante"}
                </button>
              ) : (
                p.cantidad === null && (
                  <span className="text-muted-foreground">—</span>
                )
              )}
            </div>
          ) : puedeResponder ? (
            <form
              className="flex items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (cambio) responder();
              }}
            >
              <label>
                <span className="sr-only">Cantidad de {p.producto}</span>
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  step={1}
                  value={cantidad}
                  onChange={(e) => setCantidad(e.target.value)}
                  placeholder="0"
                  className={`${fieldClass} w-24 text-right tabular-nums`}
                />
              </label>
              <button
                type="submit"
                disabled={enviando || !cambio}
                className="inline-flex min-h-9 items-center rounded-md bg-primario px-3 text-sm font-semibold text-white disabled:opacity-50"
              >
                {enviando
                  ? "…"
                  : p.cantidad === null
                    ? "Responder"
                    : "Corregir"}
              </button>
            </form>
          ) : (
            <span className="text-base font-bold tabular-nums">
              {p.cantidad ?? "—"}
            </span>
          )}
        </td>
        <td className="px-4 py-2">
          {p.respondidoEn ? (
            <span className="flex flex-col leading-tight">
              <span>{p.respondidoPorNombre ?? "—"}</span>
              <span className="text-xs text-muted-foreground">
                {cuandoCorto(p.respondidoEn, ahora)}
              </span>
            </span>
          ) : (
            <span className="text-muted-foreground">—</span>
          )}
        </td>
      </tr>
      <tr className="border-b border-border last:border-b-0">
        <td colSpan={5} className="px-4 pb-2.5">
          <div className="flex flex-col gap-2">
            <AvisoDescuadre descuadres={p.descuadres} skuId={p.skuId} alcance={alcance} />
            {conVariantes && !verVariantes && p.cantidad !== null && (
              <p className="m-0 text-xs text-muted-foreground">
                <span className="font-medium text-foreground">
                  Por variante:
                </span>{" "}
                {ordenarVariantes(p.variantes)
                  .map((v) => `${v.variante} ${v.cantidad ?? "—"}`)
                  .join(" · ")}
              </p>
            )}
            {conVariantes && verVariantes && puedeResponder && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (variantesCompletas) responder();
                }}
                className="flex flex-col gap-2 rounded-lg border border-primario/30 bg-primario-suave/40 p-3"
              >
                <span className="text-xs font-medium text-muted-foreground">
                  Cuánto hay de cada variante de {p.producto} (0 si no hay)
                </span>
                {/* Una columna por color y, en cada una, las tallas de menor a mayor (1 dic 2026, pedido de Yiletsi). */}
                <div className="flex flex-wrap items-start gap-3">
                  {agruparVariantes(p.variantes).map((g) => (
                    <fieldset
                      key={g.color ?? "sin-color"}
                      className="m-0 flex min-w-[9rem] flex-col gap-1 rounded-md border border-border bg-card p-2"
                    >
                      <legend className="px-1 text-xs font-semibold text-primario">
                        {g.color ?? "Sin color"}
                      </legend>
                      {g.variantes.map((v) => (
                        <label
                          key={v.skuId}
                          className="flex items-center justify-between gap-3 text-xs"
                        >
                          <span className="font-medium" title={v.variante}>
                            {partesVariante(v.variante).talla ?? v.variante}
                          </span>
                          <input
                            type="number"
                            inputMode="numeric"
                            min={0}
                            step={1}
                            value={porVariante[v.skuId] ?? ""}
                            onChange={(e) =>
                              setPorVariante((x) => ({
                                ...x,
                                [v.skuId]: e.target.value,
                              }))
                            }
                            placeholder="0"
                            aria-label={`Cantidad de ${v.variante}`}
                            className={`${fieldClass} h-8 w-16 text-right text-sm tabular-nums`}
                          />
                        </label>
                      ))}
                    </fieldset>
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <span className="text-sm">
                    Total:{" "}
                    <b className="tabular-nums">
                      {totalVariantes.toLocaleString("es-PA")}
                    </b>
                  </span>
                  <button
                    type="submit"
                    disabled={enviando || !variantesCompletas}
                    className={`inline-flex min-h-9 items-center rounded-md bg-primario px-3 text-sm font-semibold text-white disabled:opacity-50 ${anilloFoco}`}
                  >
                    {enviando
                      ? "…"
                      : p.cantidad === null
                        ? "Responder"
                        : "Corregir"}
                  </button>
                  {!variantesCompletas && (
                    <span className="text-xs text-muted-foreground">
                      Escribe todas (0 si no hay).
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => setVerVariantes(false)}
                    className={`text-xs text-muted-foreground hover:text-foreground ${anilloFoco}`}
                  >
                    Cerrar
                  </button>
                </div>
              </form>
            )}
            <Observaciones
              preguntaId={p.id}
              mensajes={p.mensajes}
              para={p.pedidoPorNombre ?? "quien pidió"}
              puedeEscribir={puedeResponder}
              ahora={ahora}
            />
          </div>
        </td>
      </tr>
    </>
  );
}

/**
 * Una petición de fotos reales (20 nov 2026): en vez de la cantidad, «Subir fotos o video» (varios a la vez, desde el celular o el computador) con sus miniaturas; cada uno se puede ver en grande o
 * quitar si se subió por error. Desde el 30 nov 2026 también videos (MP4 o MOV de hasta 50 MB; las fotos hasta 15 MB). Suben directo al almacén y el servidor revisa cada archivo por su contenido.
 */
function FilaFotos({
  p,
  puedeResponder,
  ahora,
}: {
  p: PreguntaCuantoHay;
  puedeResponder: boolean;
  ahora: Date;
}) {
  const router = useRouter();
  const { mostrarToast } = useToast();
  const entrada = useRef<HTMLInputElement>(null);
  const [subiendo, setSubiendo] = useState<string | null>(null);
  const [quitando, iniciar] = useTransition();

  const subir = async (lista: FileList | null) => {
    const archivos = Array.from(lista ?? []);
    if (entrada.current) entrada.current.value = "";
    if (!archivos.length) return;
    const buenos = archivos.filter((f) => archivoAdmitido(f) !== null);
    if (buenos.length < archivos.length)
      mostrarToast(
        `${archivos.length - buenos.length} archivo(s) no se subieron: solo fotos de hasta 15 MB y videos de hasta 50 MB (graba en la calidad normal del celular, 15 a 30 segundos).`,
        "destructive",
      );
    if (!buenos.length) return;
    if (p.fotos.length + buenos.length > MAX_FOTOS_POR_PEDIDO)
      return mostrarToast(
        `Una petición admite hasta ${MAX_FOTOS_POR_PEDIDO} fotos y videos (ya tiene ${p.fotos.length}).`,
        "destructive",
      );
    let subidas = 0;
    let videos = 0;
    for (let i = 0; i < buenos.length; i += MAX_FOTOS_POR_SUBIDA) {
      const lote = buenos.slice(i, i + MAX_FOTOS_POR_SUBIDA);
      setSubiendo(
        `Subiendo ${Math.min(i + lote.length, buenos.length)} de ${buenos.length}…`,
      );
      const permiso = await prepararFotosCuantoHay(
        p.id,
        lote.map((f) => f.name),
      ).catch(() => ({ error: "No se pudo preparar la subida." }));
      if ("error" in permiso) {
        mostrarToast(permiso.error, "destructive");
        break;
      }
      const rutas: string[] = [];
      for (let k = 0; k < lote.length; k++) {
        const { error } = await supabase.storage
          .from(BUCKET_FOTOS_CUANTO_HAY)
          .uploadToSignedUrl(
            permiso.permisos[k].ruta,
            permiso.permisos[k].token,
            lote[k],
            {
              contentType:
                lote[k].type ||
                (archivoAdmitido(lote[k]) === "video"
                  ? "video/mp4"
                  : "image/jpeg"),
            },
          );
        if (!error) rutas.push(permiso.permisos[k].ruta);
      }
      if (!rutas.length) {
        mostrarToast(
          "No se pudieron subir los archivos. Revisa la conexión e inténtalo de nuevo.",
          "destructive",
        );
        break;
      }
      const r = await registrarFotosCuantoHay(p.id, rutas).catch(() => ({
        error: "No se pudieron guardar los archivos.",
      }));
      if ("error" in r) {
        mostrarToast(r.error, "destructive");
        break;
      }
      subidas += r.fotos;
      videos += r.videos;
    }
    setSubiendo(null);
    if (subidas || videos)
      mostrarToast(
        `Listo: ${cuantosArchivos(subidas, videos)}. Le llegó a ${p.pedidoPorNombre ?? "quien las pidió"}.`,
      );
    router.refresh();
  };

  const quitar = (id: string) =>
    iniciar(async () => {
      const r = await quitarFotoCuantoHay(id).catch(() => ({
        error: "No se pudo quitar la foto.",
      }));
      if ("error" in r) return mostrarToast(r.error, "destructive");
      router.refresh();
    });

  return (
    <>
      <tr className="border-b-0">
        <td className="px-4 py-2 font-medium">
          {p.producto}
          <span className="ml-2 rounded-full bg-primario-suave px-2 py-0.5 text-xs font-medium text-primario">
            Fotos o video
          </span>
          {p.pais && (
            <span className="ml-1.5 rounded-full border border-border px-2 py-0.5 text-xs font-normal text-muted-foreground">
              {p.pais}
            </span>
          )}
        </td>
        <td className="px-2 py-2 text-muted-foreground">{p.nota ?? "—"}</td>
        <td className="px-2 py-2">
          <span className="flex flex-col leading-tight">
            <span className="font-semibold">{p.pedidoPorNombre ?? "—"}</span>
            <span className="text-xs text-muted-foreground">
              {cuandoCorto(p.creadoEn, ahora)}
            </span>
          </span>
        </td>
        <td className="px-2 py-2">
          <div className="flex flex-col gap-2">
            {p.fotos.length > 0 && (
              <ArchivosReales
                archivos={p.fotos}
                producto={p.producto}
                onQuitar={puedeResponder ? quitar : undefined}
                quitando={quitando}
              />
            )}
            {puedeResponder ? (
              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={entrada}
                  type="file"
                  accept="image/*,video/*"
                  multiple
                  className="sr-only"
                  id={`fotos-${p.id}`}
                  aria-label={`Fotos o video de ${p.producto}`}
                  onChange={(e) => void subir(e.target.files)}
                  disabled={!!subiendo}
                />
                <button
                  type="button"
                  onClick={() => entrada.current?.click()}
                  disabled={!!subiendo}
                  className={`inline-flex min-h-9 items-center rounded-md bg-primario px-3 text-sm font-semibold text-white disabled:opacity-50 ${anilloFoco}`}
                >
                  {subiendo ??
                    (p.fotos.length ? "Subir más" : "Subir fotos o video")}
                </button>
              </div>
            ) : (
              p.fotos.length === 0 && (
                <span className="text-muted-foreground">—</span>
              )
            )}
          </div>
        </td>
        <td className="px-4 py-2">
          {p.respondidoEn ? (
            <span className="flex flex-col leading-tight">
              <span>{p.respondidoPorNombre ?? "—"}</span>
              <span className="text-xs text-muted-foreground">
                {cuandoCorto(p.respondidoEn, ahora)}
              </span>
            </span>
          ) : (
            <span className="text-muted-foreground">—</span>
          )}
        </td>
      </tr>
      <tr className="border-b border-border last:border-b-0">
        <td colSpan={5} className="px-4 pb-2.5">
          <Observaciones
            preguntaId={p.id}
            mensajes={p.mensajes}
            para={p.pedidoPorNombre ?? "quien pidió"}
            puedeEscribir={puedeResponder}
            ahora={ahora}
          />
        </td>
      </tr>
    </>
  );
}

/** El panel de Yiletsi (16 nov 2026): una tabla con un renglón por tienda y debajo sus preguntas, la más vieja primero. */
export function ResponderCuantoHay({
  grupos,
  respondidas,
  puedeResponder,
  alcance,
}: {
  grupos: {
    tienda: { id: string; nombre: string };
    preguntas: PreguntaCuantoHay[];
  }[];
  respondidas: boolean;
  puedeResponder: boolean;
  /** Qué puede hacer la persona en Inventario (para ofrecer «Corregir» en el aviso de «No cuadra»). */
  alcance: AlcanceInventario;
}) {
  const ahora = new Date();
  return (
    <div className="flex flex-col gap-2">
      <div className="overflow-x-auto rounded-lg border border-border bg-card">
        <table className="w-full min-w-[760px] border-collapse text-sm">
          <thead>
            <tr className="text-left text-muted-foreground">
              <th className="border-b border-border px-4 py-2 font-medium">
                Producto
              </th>
              <th className="border-b border-border px-2 py-2 font-medium">
                Nota
              </th>
              <th className="border-b border-border px-2 py-2 font-medium">
                Pidió
              </th>
              <th className="border-b border-border px-2 py-2 font-medium">
                Cantidad o fotos
              </th>
              <th className="border-b border-border px-4 py-2 font-medium">
                Respondió
              </th>
            </tr>
          </thead>
          <tbody>
            {grupos.length === 0 ? (
              <tr>
                <td
                  colSpan={5}
                  className="px-4 py-6 text-center text-muted-foreground"
                >
                  {respondidas
                    ? "No hay respuestas en los últimos 7 días."
                    : "No hay preguntas pendientes."}
                </td>
              </tr>
            ) : (
              grupos.flatMap((g) => [
                <tr key={`t-${g.tienda.id}`} className="bg-primario-suave">
                  <th
                    colSpan={5}
                    scope="colgroup"
                    className="px-4 py-1.5 text-left font-bold text-primario"
                  >
                    {g.tienda.nombre} · {g.preguntas.length}
                  </th>
                </tr>,
                ...g.preguntas.map((p) =>
                  p.tipo === "fotos" ? (
                    <FilaFotos
                      key={`${p.id}-${p.fotos.length}`}
                      p={p}
                      puedeResponder={puedeResponder}
                      ahora={ahora}
                    />
                  ) : (
                    <Fila
                      key={`${p.id}-${p.cantidad ?? ""}`}
                      p={p}
                      puedeResponder={puedeResponder}
                      ahora={ahora}
                      alcance={alcance}
                    />
                  ),
                ),
              ])
            )}
          </tbody>
        </table>
      </div>
      <p className="m-0 text-xs text-muted-foreground">
        Al responder o subir las fotos o el video, le llega el aviso a quien lo
        pidió (en «Para ti») y pasa a «Respondidas». Videos de hasta 50 MB:
        graba en la calidad normal del celular, de 15 a 30 segundos.
      </p>
    </div>
  );
}
