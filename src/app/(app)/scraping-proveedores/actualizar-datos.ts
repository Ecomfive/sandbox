import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import type { UsuarioActual } from "@/lib/auth";
import { paisesDropiDe, puedeActualizarDropi } from "@/lib/dropi-actualizar/partes";
import { cargarPanel } from "../publicaciones-dropi/actualizar/datos";

/** Lo que necesita «Actualizar ahora»: la lectura de Competencia del país, para quien actualiza Dropi y solo de los países de los proveedores que se siguen. */
export async function datosActualizarReferentes(supabase: SupabaseClient, usuario: UsuarioActual, paisesSeguidos: string[]) {
  const paises = puedeActualizarDropi(usuario) ? paisesDropiDe(usuario.paisesPermitidos).filter((c) => paisesSeguidos.includes(c)) : [];
  return paises.length ? { paises, panel: await cargarPanel(supabase, usuario.id, paises) } : null;
}
