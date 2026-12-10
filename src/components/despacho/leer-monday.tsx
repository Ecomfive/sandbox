"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

/** Al abrir el tablero trae lo que se haya cambiado en Monday y, si leyó, vuelve a pintar la pantalla. */
export function LeerMonday() {
  const router = useRouter();
  const [leyendo, setLeyendo] = useState(true);
  useEffect(() => {
    let vivo = true;
    fetch("/api/postventa/leer-monday", { method: "POST" })
      .then((r) => (r.ok ? r.json() : null))
      .then((r: { cambio?: boolean } | null) => {
        if (vivo && r?.cambio) router.refresh();
      })
      .catch(() => {})
      .finally(() => vivo && setLeyendo(false));
    return () => {
      vivo = false;
    };
  }, [router]);
  return (
    <span role="status" className="self-center text-xs text-muted-foreground">
      {leyendo ? "Trayendo lo nuevo de Monday…" : ""}
    </span>
  );
}
