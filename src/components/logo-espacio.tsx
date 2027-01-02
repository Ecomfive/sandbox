import Image from "next/image";
import { X_BANDA, X_BRAZOS } from "@/lib/espacios/logo-x";

type Tono = "blanco" | "rojo" | "negro";
const COLOR_X: Record<Tono, { banda: string; brazos: string }> = {
  blanco: { banda: "#ffffff", brazos: "#2dd4bf" },
  rojo: { banda: "var(--primario)", brazos: "#14b8a6" },
  negro: { banda: "#18181b", brazos: "#52525b" },
};

/**
 * El logo del espacio: el de Ecomfive en el Espacio 1 y la X en los demás. `tono` es el fondo para el que va: `blanco` sobre el riel negro, `rojo` el de color (en la X, el azul
 * verdoso) y `negro` para lo impreso. El tamaño de cada uno va aparte porque uno es ancho y el otro cuadrado.
 */
export function LogoEspacio({ principal, tono, claseEcomfive, claseX, alt = "" }: { principal: boolean; tono: Tono; claseEcomfive: string; claseX: string; alt?: string }) {
  if (principal) return <Image src={`/brand/ecomfive-${tono}.png`} alt={alt && "Ecomfive"} width={161} height={44} className={claseEcomfive} />;
  const c = COLOR_X[tono];
  return (
    <svg viewBox="4 6 56 52" className={claseX} {...(alt ? { role: "img", "aria-label": alt } : { "aria-hidden": true })}>
      <path d={X_BANDA} fill={c.banda} />
      <path d={X_BRAZOS} fill={c.brazos} />
    </svg>
  );
}
