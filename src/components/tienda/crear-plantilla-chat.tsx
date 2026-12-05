"use client";

import { useState, useTransition } from "react";
import { anilloFoco, fieldClass, labelClass } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { Ventana } from "@/components/ui/ventana";
import {
  crearPlantillaTienda,
  prepararMediaPlantilla,
} from "@/app/(app)/tienda-pedidos/confirmacion/plantillas-actions";
import { supabase } from "@/lib/supabase/client";
import {
  validarDatosPlantilla,
  type BotonPlantilla,
  type CategoriaPlantilla,
  type EncabezadoPlantilla,
  type TipoBotonPlantilla,
} from "@/lib/tienda/plantillas-icomfly";
import { motivoDeRechazoEnvio } from "@/lib/whatsapp/archivos";

const IDIOMAS = [
  { id: "es", etiqueta: "Español (es)" },
  { id: "es_MX", etiqueta: "Español México (es_MX)" },
  { id: "es_ES", etiqueta: "Español España (es_ES)" },
  { id: "es_AR", etiqueta: "Español Argentina (es_AR)" },
  { id: "en", etiqueta: "Inglés (en)" },
  { id: "en_US", etiqueta: "Inglés US (en_US)" },
  { id: "pt_BR", etiqueta: "Portugués Brasil (pt_BR)" },
];

const ETIQUETA_BOTON: Record<TipoBotonPlantilla, string> = {
  quick_reply: "Respuesta rápida",
  url: "Ir al sitio web",
  phone: "Llamar a número",
  copy_code: "Copiar código",
};

/**
 * Modal para crear una plantilla de WhatsApp en iComfly (y enviarla a aprobación de Meta si es de texto).
 */
export function CrearPlantillaChat({
  tiendas,
  tiendaInicial,
  abierto,
  alCerrar,
  alCreada,
}: {
  tiendas: { id: string; nombre: string }[];
  tiendaInicial?: string | null;
  abierto: boolean;
  alCerrar: () => void;
  alCreada: (tiendaId: string) => void;
}) {
  const { mostrarToast } = useToast();
  const [tiendaId, setTiendaId] = useState(
    () => tiendaInicial || tiendas[0]?.id || "",
  );
  const [nombre, setNombre] = useState("");
  const [categoria, setCategoria] = useState<CategoriaPlantilla>("UTILITY");
  const [idioma, setIdioma] = useState("es");
  const [encabezadoTipo, setEncabezadoTipo] =
    useState<EncabezadoPlantilla>("ninguno");
  const [encabezadoTexto, setEncabezadoTexto] = useState("");
  const [archivoMedia, setArchivoMedia] = useState<File | null>(null);
  const [cuerpo, setCuerpo] = useState("");
  const [pie, setPie] = useState("");
  const [botones, setBotones] = useState<BotonPlantilla[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [enviando, empezar] = useTransition();

  if (!abierto) return null;

  const esMultimedia =
    encabezadoTipo === "imagen" ||
    encabezadoTipo === "video" ||
    encabezadoTipo === "documento";

  const agregarVariable = () => {
    const nums = [...cuerpo.matchAll(/\{\{\s*(\d+)\s*\}\}/g)].map((m) =>
      Number(m[1]),
    );
    const siguiente = nums.length ? Math.max(...nums) + 1 : 1;
    setCuerpo((c) => `${c}${c && !c.endsWith(" ") ? " " : ""}{{${siguiente}}}`);
  };

  const agregarBoton = (tipo: TipoBotonPlantilla) => {
    if (botones.length >= 10) return;
    setBotones((b) => [...b, { tipo, texto: "", valor: "" }]);
  };

  function guardar(enviarAMeta: boolean) {
    setError(null);
    if (esMultimedia && !archivoMedia) {
      return setError("Selecciona el archivo para el encabezado multimedia.");
    }
    if (archivoMedia) {
      const rechazo = motivoDeRechazoEnvio({
        tamano: archivoMedia.size,
        nombre: archivoMedia.name,
        tipo: archivoMedia.type,
      });
      if (rechazo) return setError(rechazo);
    }

    const base = {
      nombre: nombre.trim().toLowerCase(),
      categoria,
      idioma,
      encabezadoTipo,
      encabezadoTexto:
        encabezadoTipo === "texto" ? encabezadoTexto.trim() : undefined,
      encabezadoMediaUrl: esMultimedia ? "https://pendiente.local/media" : undefined,
      cuerpo: cuerpo.trim(),
      pie: pie.trim() || undefined,
      botones: botones.length ? botones : undefined,
    };
    const errValid = validarDatosPlantilla(base);
    if (errValid) return setError(errValid);

    empezar(async () => {
      let rutaMedia: string | undefined;
      if (esMultimedia && archivoMedia) {
        const perm = await prepararMediaPlantilla(
          tiendaId,
          archivoMedia.name,
          archivoMedia.size,
        ).catch(() => ({ error: "No se pudo preparar la subida." }));
        if ("error" in perm) return setError(perm.error);
        const { error: errSub } = await supabase.storage
          .from("whatsapp-importados")
          .uploadToSignedUrl(perm.ruta, perm.token, archivoMedia, {
            contentType: archivoMedia.type || undefined,
          });
        if (errSub) return setError("No se pudo subir el archivo del encabezado.");
        rutaMedia = perm.ruta;
      }

      const r = await crearPlantillaTienda({
        tiendaId,
        datos: {
          ...base,
          encabezadoMediaUrl: undefined,
        },
        enviarAMeta,
        rutaMedia,
        nombreMedia: archivoMedia?.name,
      }).catch(() => ({ error: "No se pudo crear la plantilla en iComfly." }));

      if ("error" in r) return setError(r.error);
      mostrarToast(
        r.aviso ??
          (r.enviadaAMeta
            ? "Plantilla creada en iComfly y enviada a aprobación de Meta."
            : "Borrador de plantilla guardado en iComfly."),
      );
      alCreada(tiendaId);
      alCerrar();
    });
  }

  return (
    <Ventana
      abierto
      alCerrar={enviando ? () => undefined : alCerrar}
      titulo="Nueva plantilla de WhatsApp (iComfly)"
      ancho="lg"
    >
      <div className="grid grid-cols-1 gap-5 p-5 md:grid-cols-2">
        <div className="flex flex-col gap-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1">
              <span className={labelClass}>Tienda</span>
              <select
                value={tiendaId}
                disabled={enviando}
                onChange={(e) => setTiendaId(e.target.value)}
                className={fieldClass}
              >
                {tiendas.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.nombre}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1">
              <span className={labelClass}>Nombre (minúsculas y _)</span>
              <input
                type="text"
                disabled={enviando}
                value={nombre}
                onChange={(e) =>
                  setNombre(
                    e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, "_"),
                  )
                }
                placeholder="ej: confirmacion_pedido"
                data-enfocar
                className={fieldClass}
              />
            </label>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1">
              <span className={labelClass}>Categoría</span>
              <select
                value={categoria}
                disabled={enviando}
                onChange={(e) =>
                  setCategoria(e.target.value as CategoriaPlantilla)
                }
                className={fieldClass}
              >
                <option value="UTILITY">Utilidad</option>
                <option value="MARKETING">Marketing</option>
                <option value="AUTHENTICATION">Autenticación</option>
              </select>
            </label>

            <label className="flex flex-col gap-1">
              <span className={labelClass}>Idioma</span>
              <select
                value={idioma}
                disabled={enviando}
                onChange={(e) => setIdioma(e.target.value)}
                className={fieldClass}
              >
                {IDIOMAS.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.etiqueta}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="flex flex-col gap-1">
            <span className={labelClass}>Encabezado (opcional)</span>
            <select
              value={encabezadoTipo}
              disabled={enviando}
              onChange={(e) => {
                setEncabezadoTipo(e.target.value as EncabezadoPlantilla);
                setArchivoMedia(null);
              }}
              className={fieldClass}
            >
              <option value="ninguno">Ninguno</option>
              <option value="texto">Texto (máx. 60 caracteres)</option>
              <option value="imagen">Imagen (JPG/PNG)</option>
              <option value="video">Video (MP4)</option>
              <option value="documento">Documento (PDF)</option>
              <option value="ubicacion">Ubicación</option>
            </select>
          </label>

          {encabezadoTipo === "texto" && (
            <label className="flex flex-col gap-1">
              <span className={labelClass}>Texto del encabezado</span>
              <input
                type="text"
                maxLength={60}
                disabled={enviando}
                value={encabezadoTexto}
                onChange={(e) => setEncabezadoTexto(e.target.value)}
                placeholder="Ej: Actualización de tu pedido"
                className={fieldClass}
              />
            </label>
          )}

          {esMultimedia && (
            <label className="flex flex-col gap-1">
              <span className={labelClass}>Archivo del encabezado</span>
              <input
                type="file"
                disabled={enviando}
                accept={
                  encabezadoTipo === "imagen"
                    ? "image/jpeg,image/png"
                    : encabezadoTipo === "video"
                      ? "video/mp4,video/3gpp"
                      : ".pdf"
                }
                onChange={(e) => setArchivoMedia(e.target.files?.[0] ?? null)}
                className="text-xs text-muted-foreground"
              />
              <span className="text-[11px] text-muted-foreground">
                Se guardará como borrador en iComfly (las plantillas con archivo multimedia se envían a Meta desde iComfly).
              </span>
            </label>
          )}

          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between gap-2">
              <span className={labelClass}>Cuerpo del mensaje</span>
              <button
                type="button"
                disabled={enviando}
                onClick={agregarVariable}
                className={`cursor-pointer text-xs font-medium text-primario hover:underline ${anilloFoco}`}
              >
                + Agregar variable
              </button>
            </div>
            <textarea
              rows={4}
              maxLength={1024}
              disabled={enviando}
              value={cuerpo}
              onChange={(e) => setCuerpo(e.target.value)}
              placeholder="Hola {{1}}, te escribimos de tu tienda para confirmar tu pedido."
              className={`${fieldClass} resize-y`}
            />
            <span className="text-right text-[11px] text-muted-foreground tabular-nums">
              {cuerpo.length} / 1024
            </span>
          </div>

          <label className="flex flex-col gap-1">
            <span className={labelClass}>Pie de página (opcional)</span>
            <input
              type="text"
              maxLength={60}
              disabled={enviando}
              value={pie}
              onChange={(e) => setPie(e.target.value)}
              placeholder="Ej: Responde STOP para dejar de recibir mensajes"
              className={fieldClass}
            />
          </label>

          <div className="flex flex-col gap-2">
            <span className={labelClass}>Botones (opcional, máx. 10)</span>
            <div className="flex flex-wrap gap-1.5">
              {(["quick_reply", "url", "phone", "copy_code"] as const).map(
                (t) => (
                  <button
                    key={t}
                    type="button"
                    disabled={enviando || botones.length >= 10}
                    onClick={() => agregarBoton(t)}
                    className={`cursor-pointer rounded-md border border-border bg-card px-2 py-1 text-xs hover:bg-muted disabled:opacity-40 ${anilloFoco}`}
                  >
                    + {ETIQUETA_BOTON[t]}
                  </button>
                ),
              )}
            </div>
            {botones.map((b, idx) => (
              <div
                key={idx}
                className="flex flex-wrap items-center gap-1.5 rounded-lg border border-border bg-muted/25 p-2"
              >
                <span className="text-[11px] font-medium text-muted-foreground">
                  {ETIQUETA_BOTON[b.tipo]}
                </span>
                <input
                  type="text"
                  maxLength={25}
                  value={b.texto}
                  onChange={(e) =>
                    setBotones((bs) =>
                      bs.map((x, j) =>
                        j === idx ? { ...x, texto: e.target.value } : x,
                      ),
                    )
                  }
                  placeholder="Texto del botón"
                  className="h-8 min-w-0 flex-1 rounded-md border border-border-control bg-card px-2 text-xs"
                />
                {b.tipo !== "quick_reply" && (
                  <input
                    type="text"
                    value={b.valor ?? ""}
                    onChange={(e) =>
                      setBotones((bs) =>
                        bs.map((x, j) =>
                          j === idx ? { ...x, valor: e.target.value } : x,
                        ),
                      )
                    }
                    placeholder={
                      b.tipo === "url"
                        ? "https://..."
                        : b.tipo === "phone"
                          ? "+507..."
                          : "Código"
                    }
                    className="h-8 min-w-0 flex-1 rounded-md border border-border-control bg-card px-2 text-xs"
                  />
                )}
                <button
                  type="button"
                  aria-label="Quitar botón"
                  onClick={() =>
                    setBotones((bs) => bs.filter((_, j) => j !== idx))
                  }
                  className="cursor-pointer px-1.5 text-xs text-destructive hover:underline"
                >
                  Quitar
                </button>
              </div>
            ))}
          </div>
        </div>

        {/* Vista previa y acciones */}
        <div className="flex flex-col justify-between gap-4 rounded-xl border border-border bg-muted/20 p-4">
          <div className="flex flex-col gap-2">
            <span className="text-xs font-semibold text-muted-foreground">
              Vista previa en WhatsApp
            </span>
            <div className="flex flex-col gap-1.5 rounded-xl border border-border bg-card p-3.5 text-sm shadow-sm">
              {encabezadoTipo === "texto" && encabezadoTexto.trim() && (
                <p className="m-0 font-semibold text-foreground">
                  {encabezadoTexto}
                </p>
              )}
              {esMultimedia && (
                <p className="m-0 rounded-md bg-muted px-2.5 py-2 text-xs text-muted-foreground">
                  {archivoMedia
                    ? `Encabezado (${encabezadoTipo}): ${archivoMedia.name}`
                    : `Encabezado (${encabezadoTipo})`}
                </p>
              )}
              {encabezadoTipo === "ubicacion" && (
                <p className="m-0 rounded-md bg-muted px-2.5 py-2 text-xs text-muted-foreground">
                  Ubicación adjunta
                </p>
              )}
              <p className="m-0 whitespace-pre-wrap break-words text-foreground">
                {cuerpo.trim() || "Aquí aparecerá el texto de tu plantilla…"}
              </p>
              {pie.trim() && (
                <p className="m-0 text-xs text-muted-foreground">{pie}</p>
              )}
              {botones.length > 0 && (
                <div className="mt-1 flex flex-col gap-1 border-t border-border pt-2">
                  {botones.map((b, i) => (
                    <span
                      key={i}
                      className="rounded-md border border-border bg-muted/30 py-1 text-center text-xs font-medium text-primario"
                    >
                      {b.texto.trim() || ETIQUETA_BOTON[b.tipo]}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-col gap-3">
            {error && (
              <p
                role="alert"
                className="m-0 rounded-md bg-destructive-soft px-3 py-2 text-xs text-destructive"
              >
                {error}
              </p>
            )}
            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                disabled={enviando}
                onClick={alCerrar}
                className={`inline-flex min-h-9 cursor-pointer items-center rounded-lg border border-border bg-card px-3 text-xs font-medium hover:bg-muted disabled:opacity-50 ${anilloFoco}`}
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={enviando}
                onClick={() => guardar(false)}
                className={`inline-flex min-h-9 cursor-pointer items-center rounded-lg border border-border bg-card px-3 text-xs font-semibold hover:bg-muted disabled:opacity-50 ${anilloFoco}`}
              >
                {enviando ? "Guardando…" : "Guardar borrador"}
              </button>
              {!esMultimedia && (
                <button
                  type="button"
                  disabled={enviando}
                  onClick={() => guardar(true)}
                  className={`inline-flex min-h-9 cursor-pointer items-center rounded-lg bg-primario px-3.5 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50 ${anilloFoco}`}
                >
                  {enviando ? "Enviando…" : "Crear y enviar a Meta"}
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </Ventana>
  );
}
