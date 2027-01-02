"use client";

import { useEffect, useState } from "react";
import { anilloFoco } from "@/components/ui/field";
import { pedirExtension } from "@/lib/dropi-actualizar/extension";
import { PASOS_ACTUALIZAR_EXTENSION, PASOS_INSTALAR_EXTENSION, RUTA_ZIP_EXTENSION, VERSION_EXTENSION_DESCARGA } from "@/lib/dropi-actualizar/descarga-extension";
import { versionAnterior } from "@/lib/dropi-actualizar/version";

type Estado = { tipo: "sin" } | { tipo: "vieja"; version: string } | null;

/**
 * Franja roja para la asesora a quien le falta la extensión «Ecomfive · Dropi» o la tiene vieja (2 ene 2027, pedido de Jhokser: al actualizar una, varias dejaron sin querer la otra, y
 * hay que tener las dos). La detecta el navegador: le pregunta su versión a la extensión por el puente de la página, igual que «Actualizar este pedido»; si no responde en dos intentos,
 * no está instalada en este Chrome. No se puede cerrar: se quita sola al recargar con la extensión al día. Solo sale a quien también le sale la de «Ecomfive · Uso».
 */
export function AvisoExtensionDropi() {
  const [estado, setEstado] = useState<Estado>(null);
  useEffect(() => {
    let vivo = true;
    let reloj: ReturnType<typeof setTimeout> | undefined;
    const preguntar = (intento: number) => {
      pedirExtension<{ version: string }>({ tipo: "hola" }, 3000)
        .then((r) => {
          const version = r?.version ?? null;
          if (vivo) setEstado(version && versionAnterior(version, VERSION_EXTENSION_DESCARGA) ? { tipo: "vieja", version } : null);
        })
        .catch((e: unknown) => {
          // Solo «no respondió» quiere decir que no está; cualquier otro error (p. ej. la extensión se recargó con la página abierta) no se avisa.
          if (!vivo || !(e instanceof Error) || !/no respondió/.test(e.message)) return;
          if (intento < 1) reloj = setTimeout(() => preguntar(intento + 1), 2500);
          else setEstado({ tipo: "sin" });
        });
    };
    preguntar(0);
    return () => {
      vivo = false;
      if (reloj) clearTimeout(reloj);
    };
  }, []);
  if (!estado) return null;
  const vieja = estado.tipo === "vieja";
  return (
    <div role="alert" className="bg-destructive px-4 py-2.5 text-sm text-background">
      <p className="m-0 font-semibold">
        {vieja ? `Hay que actualizar la extensión «Ecomfive · Dropi»: tienes la ${estado.version} y la actual es la ${VERSION_EXTENSION_DESCARGA}.` : "Falta instalar la extensión «Ecomfive · Dropi»: hay que tener las dos extensiones, no solo «Ecomfive · Uso»."}
      </p>
      <p className="m-0 mt-0.5">
        Son dos extensiones distintas, cada una en su propia carpeta: no reemplaces una con la otra. «Dropi» trae al sistema el estado y la guía de Servientrega (SISCORE); «Uso» mide tu tiempo.{" "}
        <a href={RUTA_ZIP_EXTENSION} download className="font-semibold underline underline-offset-2">
          Descargar «Ecomfive · Dropi»
        </a>
      </p>
      <details className="mt-1">
        <summary className={`cursor-pointer rounded font-semibold ${anilloFoco}`}>Cómo {vieja ? "actualizarla" : "instalarla"}</summary>
        <ol className="m-0 mt-1 list-decimal pl-5">
          {(vieja ? PASOS_ACTUALIZAR_EXTENSION : PASOS_INSTALAR_EXTENSION).map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ol>
      </details>
    </div>
  );
}
