import { AtajosTeclado } from "@/components/atajos-teclado";
import { BotonNotasMeta } from "@/components/boton-notas-meta";
import { BusquedaGlobal } from "@/components/busqueda-global";
import { CampanaPendientes } from "@/components/campana-pendientes";
import { EnLinea } from "@/components/en-linea";
import { MenuCrear } from "@/components/menu-crear";
import { MenuCuenta } from "@/components/menu-cuenta";
import { SelectorContexto } from "@/components/selector-contexto";
import { SelectorEspacio } from "@/components/selector-espacio";
import { SelectorTienda } from "@/components/tienda-global/selector-tienda";
import { getUsuarioActual } from "@/lib/auth";
import type { PendientesMenu } from "@/lib/contadores-menu";
import { accionesCrearPermitidas } from "@/lib/crear-global";
import { veEnLinea } from "@/lib/en-linea";
import { getTiendaActual, listarTiendas } from "@/lib/finanzas/tienda-actual";
import { createServiceClient } from "@/lib/supabase/server";
import { ESPACIO_1_ID } from "@/lib/espacios/constantes";
import { administraIntegraciones } from "@/lib/quickbooks/permiso";
import { getPaisActual } from "@/lib/pais";
import { getPlataformaActual } from "@/lib/plataforma-actual";
import { plataformasDePais } from "@/lib/plataformas";
import type { PaginaBuscable } from "@/lib/paleta";
import { Suspense } from "react";

/** Módulos con páginas que usan la tienda global de Finanzas (sin ninguno, no se muestra la tienda). */
const MODULOS_CON_TIENDA = ["estado-resultados", "rentabilidad", "ventas-tiendas", "presupuesto"];

/**
 * Barra de arriba: quién está en línea a la izquierda (Admin y CEO; el buscador se abre con ⌘K o «/», sin caja) y, a la derecha, la tienda (solo en las páginas de Finanzas que la
 * usan), el contexto (país y plataforma), «Crear», la campana de pendientes y el menú de la persona. `pendientes` es la
 * misma promesa del menú lateral; la plataforma (Dropi o Drop) es la que se eligió con el selector.
 */
export async function NavBar({
  paginas,
  pendientes,
}: {
  paginas: PaginaBuscable[];
  pendientes: Promise<PendientesMenu>;
}) {
  const supabase = createServiceClient();
  // Las tiendas se guardan un minuto en memoria (iguales para todos): se piden a la vez que lo demás.
  const [pais, usuario, todasLasTiendas, tiendaActual] = await Promise.all([getPaisActual(supabase), getUsuarioActual(), listarTiendas(supabase), getTiendaActual(supabase)]);
  const plataforma = await getPlataformaActual(pais.codigo);
  const accionesCrear = usuario ? accionesCrearPermitidas(usuario.modulos, usuario.modulosSoloLectura) : [];
  const conTienda = !!usuario && MODULOS_CON_TIENDA.some((m) => usuario.modulos.includes(m));
  const tiendas = conTienda ? todasLasTiendas : [];

  return (
    <header data-sin-imprimir className="border-b border-border bg-card">
      <div className="flex items-center justify-between gap-2 py-3 pr-4 pl-14 sm:gap-3 sm:pr-6 md:pl-6">
        {/* Sin la caja del buscador (18 nov 2026): se abre con Ctrl K o «/». A la izquierda, quién está en línea, solo para Admin y CEO. */}
        <BusquedaGlobal paginas={paginas} acciones={accionesCrear} conBoton={false} />
        {/* Espacio de trabajo (solo con los espacios encendidos): arriba a la izquierda, como en la app de Jorge. */}
        {usuario?.espacio && <SelectorEspacio actual={{ id: usuario.espacio.id, nombre: usuario.espacio.nombre }} todos={usuario.espacio.todos} adminPlataforma={usuario.espacio.adminPlataforma} conexiones={usuario.espacio.id !== ESPACIO_1_ID && administraIntegraciones(usuario)} />}
        {usuario && veEnLinea(usuario.rolNombre) ? <EnLinea /> : <div />}
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          {tiendas.length > 0 && (
            <Suspense fallback={null}>
              <SelectorTienda tiendas={tiendas} global={tiendaActual?.id ?? null} />
            </Suspense>
          )}
          <SelectorContexto pais={pais.codigo} plataforma={plataforma} plataformas={plataformasDePais(pais.codigo)} permitidos={usuario?.paisesPermitidos ?? null} />
          {/* Solo en Anuncios Meta: muestra el botón de notas si se ocultó (26 nov 2026). */}
          {usuario?.modulos.includes("anuncios-meta") && <BotonNotasMeta />}
          <MenuCrear acciones={accionesCrear} />
          {usuario?.modulos.includes("tareas") && <CampanaPendientes pendientes={pendientes} />}
          {/* Los atajos de teclado siguen activos; su ayuda se abre desde el menú de la persona. */}
          <AtajosTeclado paginas={paginas} conBoton={false} />
          {usuario && (
            <MenuCuenta
              nombre={usuario.nombre}
              email={usuario.email}
              rol={usuario.rolNombre}
              avatarUrl={usuario.avatarUrl}
              puedeConfigurar={usuario.modulos.includes("configuracion")}
            />
          )}
        </div>
      </div>
    </header>
  );
}
