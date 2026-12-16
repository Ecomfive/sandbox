"use client";

import { useEffect, useState, useTransition } from "react";

/* eslint-disable @next/next/no-img-element -- vista previa local del archivo seleccionado antes de subirlo */
import { anilloFoco, fieldClass, labelClass } from "@/components/ui/field";
import { Ventana } from "@/components/ui/ventana";
import {
  enviarAdjuntoChat,
  prepararAdjuntoChat,
  type DestinoChat,
} from "@/app/(app)/tienda-pedidos/chat-actions";
import { supabase } from "@/lib/supabase/client";
import { limiteDeIcomfly, textoLimiteIcomfly } from "@/lib/tienda/chat-tienda";
import { motivoDeRechazoEnvio } from "@/lib/whatsapp/archivos";

/** Tipos de archivo que WhatsApp acepta por iComfly (el servidor vuelve a validar los bytes). */
export const ACEPTAR_ADJUNTOS_CHAT =
  "image/jpeg,image/png,audio/*,video/mp4,video/3gpp,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.m4a,.aac,.ogg,.amr";

const tamanoLegible = (bytes: number) =>
  bytes >= 1024 * 1024
    ? `${(bytes / 1024 / 1024).toFixed(1)} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`;

/**
 * Modal de confirmación y vista previa para enviar una captura, imagen, video, audio o documento
 * desde el chat de tienda vía iComfly.
 */
export function EnviarAdjuntoChat({
  destino,
  nombreCliente,
  archivo,
  alCerrar,
  alEnviado,
  alNecesitarPlantilla,
}: {
  destino: DestinoChat;
  nombreCliente: string | null;
  archivo: File;
  alCerrar: () => void;
  alEnviado: () => void;
  alNecesitarPlantilla: () => void;
}) {
  const [pie, setPie] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [paso, setPaso] = useState<"subiendo" | "enviando" | null>(null);
  const [, empezar] = useTransition();

  const esImagen = archivo.type.startsWith("image/");
  const esAudio =
    archivo.type.startsWith("audio/") ||
    /\.(m4a|aac|ogg|amr|mp3)$/i.test(archivo.name);
  const esVideo = archivo.type.startsWith("video/");
  const nombreMostrado = archivo.name || (esImagen ? "captura.png" : "archivo");
  const rechazo = motivoDeRechazoEnvio({
    tamano: archivo.size,
    nombre: nombreMostrado,
    tipo: archivo.type,
  });

  const [vista] = useState(() =>
    esImagen || esAudio || esVideo ? URL.createObjectURL(archivo) : null,
  );
  useEffect(
    () => () => (vista ? URL.revokeObjectURL(vista) : undefined),
    [vista],
  );

  function enviar() {
    if (rechazo || paso) return;
    setError(null);
    empezar(async () => {
      setPaso("subiendo");
      const permiso = await prepararAdjuntoChat(
        destino,
        nombreMostrado,
        archivo.size,
      ).catch(() => ({ error: "No se pudo preparar la subida." }));
      if ("error" in permiso) {
        setPaso(null);
        return setError(permiso.error);
      }
      const { error: errorSubida } = await supabase.storage
        .from("whatsapp-importados")
        .uploadToSignedUrl(permiso.ruta, permiso.token, archivo, {
          contentType: archivo.type || undefined,
        });
      if (errorSubida) {
        setPaso(null);
        return setError(
          "No se pudo subir el archivo. Revisa tu conexión e inténtalo de nuevo.",
        );
      }
      setPaso("enviando");
      const r = await enviarAdjuntoChat(
        destino,
        permiso.ruta,
        nombreMostrado,
        pie,
      ).catch(() => ({ error: "No se pudo enviar. Inténtalo de nuevo." }));
      setPaso(null);
      if (r.error) {
        const limite = limiteDeIcomfly(r.error);
        setError(limite ? textoLimiteIcomfly(limite.esperaSeg) : r.error);
        if ("necesitaPlantilla" in r && r.necesitaPlantilla) {
          alNecesitarPlantilla();
        }
        return;
      }
      alEnviado();
    });
  }

  return (
    <Ventana
      abierto
      alCerrar={paso ? () => undefined : alCerrar}
      titulo={nombreCliente ? `Enviar a ${nombreCliente}` : "Enviar archivo"}
      ancho="sm"
    >
      <form
        className="flex flex-col gap-4 p-5"
        onSubmit={(e) => {
          e.preventDefault();
          enviar();
        }}
      >
        <div className="flex flex-col items-center gap-2 rounded-lg border border-border bg-card p-3">
          {esImagen && vista && (
            <img
              src={vista}
              alt={`Vista previa de ${nombreMostrado}`}
              className="max-h-64 max-w-full rounded-md object-contain"
            />
          )}
          {esVideo && vista && (
            <video controls src={vista} className="max-h-64 max-w-full rounded-md" />
          )}
          {esAudio && vista && (
            <audio controls src={vista} className="max-w-full" />
          )}
          <span className="max-w-full truncate text-sm font-medium text-foreground">
            {nombreMostrado}
          </span>
          <span className="text-xs text-muted-foreground tabular-nums">
            {tamanoLegible(archivo.size)}
          </span>
        </div>

        {!esAudio && (
          <label className="flex flex-col gap-1">
            <span className={labelClass}>Texto (opcional)</span>
            <textarea
              value={pie}
              onChange={(e) => setPie(e.target.value)}
              rows={2}
              maxLength={1024}
              disabled={!!paso}
              data-enfocar
              placeholder="Agrega una nota o descripción para el cliente…"
              className={`${fieldClass} w-full resize-y`}
            />
          </label>
        )}

        {(rechazo || error) && (
          <p
            role="alert"
            className="m-0 rounded-md bg-destructive-soft px-3 py-2 text-sm text-destructive"
          >
            {rechazo ?? error}
          </p>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2">
          {paso && (
            <span className="mr-auto text-sm text-muted-foreground">
              {paso === "subiendo"
                ? "Subiendo el archivo…"
                : "Enviando por WhatsApp…"}
            </span>
          )}
          <button
            type="button"
            onClick={alCerrar}
            disabled={!!paso}
            className={`inline-flex min-h-10 items-center rounded-lg border border-border bg-card px-4 text-sm font-medium hover:bg-muted disabled:opacity-50 ${anilloFoco}`}
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={!!rechazo || !!paso}
            className={`inline-flex min-h-10 items-center rounded-lg bg-foreground px-4 text-sm font-semibold text-background hover:opacity-90 disabled:opacity-50 ${anilloFoco}`}
          >
            {paso ? "Enviando…" : "Enviar"}
          </button>
        </div>
      </form>
    </Ventana>
  );
}
