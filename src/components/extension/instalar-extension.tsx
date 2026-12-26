import { anilloFoco } from "@/components/ui/field";
import { PASOS_ACTUALIZAR_EXTENSION, PASOS_INSTALAR_EXTENSION, RUTA_ZIP_EXTENSION, VERSION_EXTENSION_DESCARGA } from "@/lib/dropi-actualizar/descarga-extension";

/** Los pasos de cada vez que se actualiza un pedido de interior (1 dic 2026). */
const PASOS_CADA_VEZ = [
  "Abre una pestaña nueva en este mismo Chrome, entra a servientrega-clientes.appsiscore.com e inicia sesión con la cuenta de la tienda del pedido. Déjala abierta.",
  "Vuelve a la pestaña del sistema, abre el pedido y, en «Entrega», pulsa «Actualizar este pedido».",
  "La pestaña de SISCORE pasa al frente unos segundos mientras lee y después vuelve sola. Sale «Servientrega dice: …».",
];

/**
 * Cómo descargar e instalar la extensión «Ecomfive · Dropi» y cómo usarla con SISCORE (1 dic 2026, pedido de Hernán: las asesoras no pueden pedirla a nadie;
 * el .zip se descarga desde aquí). `abierto`: se muestra desplegado (cuando el sistema ya sabe que falta o está vieja); `vieja`: pone primero cómo ponerla al día.
 */
export function InstalarExtension({
  abierto = false,
  vieja = false,
  titulo,
  pasosCadaVez = PASOS_CADA_VEZ,
  rutaZip = RUTA_ZIP_EXTENSION,
  version = VERSION_EXTENSION_DESCARGA,
  pasosInstalar = PASOS_INSTALAR_EXTENSION,
  queHace = "actualizar un pedido de interior",
  nota = "Los pedidos de ciudad no necesitan nada de esto: se actualizan desde Monday con solo pulsar el botón. Si tu Chrome es de la empresa y no deja activar el «Modo de desarrollador», avísale a quien administra el sistema.",
}: {
  abierto?: boolean;
  vieja?: boolean;
  /** Otro uso de la misma extensión (19 dic 2026: el rastreo de Costa Rica): su título, sus pasos de cada vez y su nota. */
  titulo?: string;
  pasosCadaVez?: string[];
  /** Otra extensión (28 dic 2026: «Ecomfive · Lilibot»): su .zip, su versión y sus pasos para instalarla. */
  rutaZip?: string;
  version?: string;
  pasosInstalar?: string[];
  queHace?: string;
  nota?: string;
}) {
  const lista = (pasos: string[]) => (
    <ol className="m-0 flex flex-col gap-1 pl-5">
      {pasos.map((p) => (
        <li key={p}>{p}</li>
      ))}
    </ol>
  );
  return (
    <details open={abierto} className="max-w-2xl rounded-lg border border-border bg-card p-3 text-xs">
      <summary className={`cursor-pointer rounded font-semibold text-primario ${anilloFoco}`}>{titulo ?? (vieja ? "Poner al día la extensión de Servientrega" : "Servientrega: instalar la extensión y cómo actualizar")}</summary>
      <div className="mt-2 flex flex-col gap-3">
        <a
          href={rutaZip}
          download
          className={`inline-flex min-h-8 w-fit items-center rounded-md bg-foreground px-3 font-semibold text-background hover:opacity-90 ${anilloFoco}`}
        >
          Descargar la extensión (versión {version})
        </a>
        {vieja ? (
          <div className="flex flex-col gap-1">
            <b>Poner al día la que ya tienes</b>
            {lista(PASOS_ACTUALIZAR_EXTENSION)}
          </div>
        ) : null}
        <div className="flex flex-col gap-1">
          <b>{vieja ? "Si no la tienes: instalarla (una sola vez por Chrome)" : "1. Instalarla (una sola vez por Chrome)"}</b>
          {lista(pasosInstalar)}
        </div>
        <div className="flex flex-col gap-1">
          <b>{vieja ? `Cada vez que quieras ${queHace}` : `2. Cada vez que quieras ${queHace}`}</b>
          {lista(pasosCadaVez)}
        </div>
        <p className="m-0 text-muted-foreground">{nota}</p>
      </div>
    </details>
  );
}
