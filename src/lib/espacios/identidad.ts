import { cache } from "react";
import { espacioDeLaPeticion, getEspacioActual } from "@/lib/espacios/actual";
import { marcaDe, type Marca } from "@/lib/espacios/marca";

/** Cómo se presenta el espacio de quien mira (color, logo y nombre de la pestaña). Sin sesión, o si no se puede saber, Ecomfive: es la marca del programa. */
export const identidadDelEspacio = cache(async (): Promise<{ marca: Marca | undefined; nombre: string }> => {
  const marca = marcaDe(await espacioDeLaPeticion().catch(() => null));
  if (!marca) return { marca, nombre: "Ecomfive" };
  const { getUsuarioIdSesion } = await import("@/lib/auth");
  const id = await getUsuarioIdSesion().catch(() => null);
  // Una cuenta de proveedor o de repartidor no es miembro: su pestaña va sin el nombre del espacio.
  return { marca, nombre: (id && (await getEspacioActual(id).catch(() => null))?.nombre) || "Panel" };
});
