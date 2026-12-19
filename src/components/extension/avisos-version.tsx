"use client";

import { useEffect, useState } from "react";
import { anilloFoco } from "@/components/ui/field";
import { pedirExtension } from "@/lib/dropi-actualizar/extension";
import { PASOS_ACTUALIZAR_EXTENSION, RUTA_ZIP_EXTENSION, VERSION_EXTENSION_DESCARGA } from "@/lib/dropi-actualizar/descarga-extension";
import { versionAnterior } from "@/lib/dropi-actualizar/version";

// Avisos de versión vieja (19 dic 2026, pedido de Hernán): en cada módulo que usa la extensión «Ecomfive · Dropi» o un favorito («Aplicar en Dropi», «Aplicar precios»),
// si el de esta persona quedó viejo se le dice ahí mismo, junto al botón, con los pasos para ponerlo al día. La extensión responde su versión al preguntarle; un favorito
// no se puede leer desde la página, así que se recuerda (en este navegador) con qué versión se pulsó la última vez y se avisa si no es la actual.

const CLAVE = (favorito: string) => `ecomfive-favorito-version:${favorito}`;

/** Lo llama la ventana que abre el favorito al cargar: con qué versión se pulsó. */
export function recordarVersionFavorito(favorito: string, version: string | null) {
  try {
    localStorage.setItem(CLAVE(favorito), version || "sin versión");
  } catch {
    // Sin almacenamiento (modo privado estricto): no se recuerda y no se avisa.
  }
}

/** Junto a la barra del favorito: si la última vez se pulsó uno de otra versión, «arrástralo otra vez». */
export function AvisoFavoritoViejo({ favorito, nombre, actual, alVerPasos }: { favorito: string; nombre: string; actual: string; alVerPasos?: () => void }) {
  const [usada, setUsada] = useState<string | null>(null);
  useEffect(() => {
    let v: string | null = null;
    try {
      v = localStorage.getItem(CLAVE(favorito));
    } catch {
      v = null;
    }
    // Fuera del cuerpo del efecto: no se cambia el estado mientras se dibuja.
    queueMicrotask(() => setUsada(v));
  }, [favorito]);
  if (!usada || usada === actual) return null;
  return (
    <p role="alert" className="m-0 flex flex-wrap items-center gap-2 rounded-md border border-destructive/40 bg-destructive-soft px-3 py-2 text-xs text-destructive">
      <span>
        Tu favorito «{nombre}» está desactualizado ({usada === "sin versión" ? "sin versión" : `versión ${usada}`}; la actual es la {actual}): vuelve a arrastrarlo a la barra de favoritos,
        reemplazando el viejo (clic derecho sobre el viejo › Eliminar). Hasta entonces no aplica nada.
      </span>
      {alVerPasos && (
        <button type="button" onClick={alVerPasos} className={`rounded border border-destructive/40 bg-card px-2 py-0.5 font-medium ${anilloFoco}`}>
          Ver cómo
        </button>
      )}
    </p>
  );
}

/**
 * Si la extensión de este Chrome es más vieja que la del sistema, lo dice con la descarga y los pasos para ponerla al día. Si no está instalada no dice nada (cada módulo ya
 * explica cómo instalarla). `minima`: la versión que necesita este módulo; si la de este Chrome es aún más vieja, el aviso dice que así no funciona.
 */
export function AvisoExtensionVieja({ minima }: { minima?: string }) {
  const [version, setVersion] = useState<string | null>(null);
  useEffect(() => {
    let vivo = true;
    pedirExtension<{ version: string }>({ tipo: "hola" }, 2500)
      .then((r) => vivo && setVersion(r?.version ?? null))
      .catch(() => null);
    return () => {
      vivo = false;
    };
  }, []);
  if (!version || !versionAnterior(version, VERSION_EXTENSION_DESCARGA)) return null;
  const noSirve = minima ? versionAnterior(version, minima) : false;
  return (
    <details role="alert" className="max-w-2xl rounded-md border border-destructive/40 bg-destructive-soft px-3 py-2 text-xs text-destructive" open={noSirve}>
      <summary className={`cursor-pointer rounded font-medium ${anilloFoco}`}>
        Tu extensión «Ecomfive · Dropi» está desactualizada: tienes la {version} y la actual es la {VERSION_EXTENSION_DESCARGA}.
        {noSirve ? " Así no funciona aquí: ponla al día." : " Ponla al día."}
      </summary>
      <div className="mt-2 flex flex-col gap-2 text-foreground">
        <a href={RUTA_ZIP_EXTENSION} download className={`inline-flex min-h-8 w-fit items-center rounded-md bg-foreground px-3 font-semibold text-background hover:opacity-90 ${anilloFoco}`}>
          Descargar la extensión (versión {VERSION_EXTENSION_DESCARGA})
        </a>
        <ol className="m-0 flex flex-col gap-1 pl-5">
          {PASOS_ACTUALIZAR_EXTENSION.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ol>
      </div>
    </details>
  );
}
