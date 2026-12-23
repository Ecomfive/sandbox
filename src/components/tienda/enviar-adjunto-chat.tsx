"use client";

import { useEffect, useState } from "react";

/* eslint-disable @next/next/no-img-element -- vista previa local del archivo seleccionado antes de subirlo */
import { anilloFoco, fieldClass, labelClass } from "@/components/ui/field";
import { Ventana } from "@/components/ui/ventana";
import { type DestinoChat } from "@/app/(app)/tienda-pedidos/chat-actions";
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
 * desde el chat de tienda vía iComfly. Al confirmar se cierra al instante: la subida y el envío siguen por detrás
 * (cola de salida del chat, `cola-salida-chat.ts`) y el archivo ya se ve en la conversación como «enviando».
 */
export function EnviarAdjuntoChat({
  nombreCliente,
  archivo,
  alCerrar,
  alConfirmar,
}: {
  destino?: DestinoChat;
  nombreCliente: string | null;
  archivo: File;
  alCerrar: () => void;
  alConfirmar: (pie: string) => void;
}) {
  const [pie, setPie] = useState("");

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
    if (rechazo) return;
    alConfirmar(pie.trim());
  }

  return (
    <Ventana
      abierto
      alCerrar={alCerrar}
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
              data-enfocar
              placeholder="Agrega una nota o descripción para el cliente…"
              className={`${fieldClass} w-full resize-y`}
            />
          </label>
        )}

        {rechazo && (
          <p
            role="alert"
            className="m-0 rounded-md bg-destructive-soft px-3 py-2 text-sm text-destructive"
          >
            {rechazo}
          </p>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            onClick={alCerrar}
            className={`inline-flex min-h-10 items-center rounded-lg border border-border bg-card px-4 text-sm font-medium hover:bg-muted ${anilloFoco}`}
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={!!rechazo}
            className={`inline-flex min-h-10 items-center rounded-lg bg-foreground px-4 text-sm font-semibold text-background hover:opacity-90 disabled:opacity-50 ${anilloFoco}`}
          >
            Enviar
          </button>
        </div>
      </form>
    </Ventana>
  );
}
