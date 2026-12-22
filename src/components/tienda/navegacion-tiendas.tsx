"use client";

import Link from "next/link";
import { useState } from "react";
import { anilloFoco } from "@/components/ui/field";

export interface ItemNavegacion {
  href: string;
  texto: string;
  activo: boolean;
}

/**
 * La barra de tiendas de Gestión de tienda (22 dic 2026, pedido de Jhokser: «al pasar de una tienda a otra se queda pegado, no responde al primer clic»). Cambiar de tienda vuelve a pedir toda la página al servidor y
 * dibujar miles de pedidos, y eso tarda varios segundos sin que nada cambie en pantalla; por eso se hacía clic otra vez. Ahora el botón elegido se marca al instante, muestra un círculo que gira y arriba
 * corre una barra de carga (las dos con animaciones que no dependen del hilo principal, para que se vean aunque la página esté ocupada dibujando). Un segundo clic en lo que ya se está cargando se ignora, y pasar el cursor
 * (o tocar) por un botón ya trae sus datos por adelantado, así el cambio sale casi enseguida.
 */
export function NavegacionTiendas({ items, clave }: { items: ItemNavegacion[]; /** Cambia cuando llega la página nueva: apaga lo «cargando». */ clave: string }) {
  const [elegido, setElegido] = useState<{ clave: string; href: string } | null>(null);
  const yendoA = elegido && elegido.clave === clave ? elegido.href : null;
  const [adelantados, setAdelantados] = useState<ReadonlySet<string>>(new Set());
  const adelantar = (href: string) => setAdelantados((s) => (s.has(href) ? s : new Set(s).add(href)));

  return (
    <>
      {yendoA && (
        <div role="progressbar" aria-label="Cargando" className="fixed inset-x-0 top-0 z-50 h-0.5 overflow-hidden bg-primario-suave">
          <div className="barra-carga-tienda h-full w-1/3 bg-primario" />
        </div>
      )}
      <nav aria-label="Tienda" aria-busy={yendoA ? true : undefined} className="flex flex-wrap gap-2">
        {items.map((it) => {
          const activo = yendoA ? yendoA === it.href : it.activo;
          const cargando = yendoA === it.href;
          return (
            <Link
              key={it.href}
              href={it.href}
              prefetch={adelantados.has(it.href) ? true : undefined}
              onPointerEnter={() => adelantar(it.href)}
              onFocus={() => adelantar(it.href)}
              onTouchStart={() => adelantar(it.href)}
              onClick={(e) => {
                // Abrir en otra pestaña (Ctrl, Cmd, Mayús o clic del medio) no cambia esta página.
                if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                // Lo que ya se está cargando, o la tienda que ya se mira, no se pide otra vez (varios clics seguidos).
                if (cargando || it.activo) {
                  e.preventDefault();
                  return;
                }
                setElegido({ clave, href: it.href });
                // Si algo falla y la página nueva no llega, el botón no se queda cargando para siempre.
                setTimeout(() => setElegido((x) => (x && x.href === it.href ? null : x)), 25_000);
              }}
              aria-current={activo ? "page" : undefined}
              className={`inline-flex min-h-9 items-center gap-2 rounded-full border px-3.5 text-sm font-medium whitespace-nowrap ${anilloFoco} ${
                activo ? "border-primario bg-primario-suave text-primario" : "border-border bg-card text-foreground-soft hover:bg-muted"
              }`}
            >
              {it.texto}
              {cargando && <span aria-hidden="true" className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-primario border-t-transparent" />}
            </Link>
          );
        })}
      </nav>
    </>
  );
}
