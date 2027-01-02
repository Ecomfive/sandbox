"use client";

import { PanelAyuda } from "@/components/ayuda/panel-ayuda";
import { Fragment, Suspense, use, useState, useSyncExternalStore, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { almacen } from "@/components/tabla/almacen";
import { ContadorMenu, ContadorSobreIcono } from "@/components/sidebar-contador";
import { useListasEspacio } from "@/components/espacio-contexto";
import { LogoEspacioActual } from "@/components/logo-espacio-actual";
import { FavoritoToggle } from "@/components/favorito-toggle";
import { anilloFoco } from "@/components/ui/field";
import { Tooltip } from "@/components/ui/tooltip";
import { usePendientesVivos } from "@/components/pendientes-vivos";
import { hayUrgentes, textoDeUrgentes, urgentesDeMenu } from "@/lib/avisos-urgentes";
import { SIN_PENDIENTES, type PendientesMenu } from "@/lib/contadores-menu";
import { conPendientesVivos } from "@/lib/pendientes-vivos";
import { FRENTES, PRONTO_NAV, agruparPaginas, encontrarSeccionActiva, moduloDeHref, puedeAbrirPagina, type NavItem, type NavSection } from "@/lib/nav-data";
import { ActualizarIcon, AjustesIcon, AvisosIcon, AyudaIcon, BabyYodaIcon, ConfiguracionIcon, DashboardIcon, HistorialIcon, ICONOS_PAGINA, SECTION_ICONS } from "@/lib/nav-icons";

/** Si el panel de páginas está oculto («cerrado»); se guarda en el navegador de cada persona. */
const CLAVE_PANEL = "sidebar-panel-v1";

function ToggleIcon(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} {...props}>
      <rect x="3.5" y="4.5" width="17" height="15" rx="2" />
      <path d="M9.5 4.5v15" />
    </svg>
  );
}

function ContraerIcon(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" {...props}>
      <path d="m11 17-5-5 5-5" />
      <path d="m18 17-5-5 5-5" />
    </svg>
  );
}

function puedeVer(modulosPermitidos: string[] | null | undefined, href?: string) {
  if (!href || !modulosPermitidos) return true;
  return puedeAbrirPagina(modulosPermitidos, href);
}

interface AreaVisible {
  area: NavSection;
  /** Las páginas del área que esta persona puede abrir. */
  items: NavItem[];
}

/** Si a la persona le falta algún módulo del menú: su menú es solo lo suyo, sin «Próximamente» ni Baby Yoda que no le tocan. */
function tieneAccesoLimitado(areas: NavSection[], modulos: string[] | null | undefined): boolean {
  if (!modulos) return false;
  return areas.some((a) => a.items.some((i) => !puedeVer(modulos, i.href)));
}

/**
 * Las áreas tal como las ve la persona: solo las páginas de sus módulos y sin áreas vacías. Un área vacía por diseño
 * (`mostrarVacia`, «Próximamente») solo se ve con acceso completo: con acceso limitado el menú es solo lo suyo.
 */
function areasVisibles(areas: NavSection[], modulos: string[] | null | undefined): AreaVisible[] {
  const limitado = tieneAccesoLimitado(areas, modulos);
  return areas
    .map((area) => ({ area, items: area.items.filter((item) => puedeVer(modulos, item.href)) }))
    .filter((a) => a.items.length > 0 || (!limitado && a.area.mostrarVacia));
}

/** Pendientes de una página: el Centro de notificaciones muestra el total; las demás, lo suyo. */
function cantidadDe(item: NavItem, pendientes: PendientesMenu): number {
  if (!item.href) return 0;
  return item.href === "/notificaciones" ? pendientes.total : (pendientes.contadores[item.href] ?? 0);
}

function esActiva(pathname: string, href: string) {
  return pathname === href || (href !== "/" && pathname.startsWith(`${href}/`));
}

/** Una página del panel: su enlace, lo pendiente y la estrella para fijarla. */
function ItemPagina({
  item,
  pathname,
  favoritos,
  pendientes,
  alNavegar,
}: {
  item: NavItem;
  pathname: string;
  favoritos: string[];
  pendientes: PendientesMenu;
  alNavegar?: () => void;
}) {
  if (!item.href) return null;
  // La entrada única de Gestión de IDs sigue a la plataforma: si se está en la gestión de Drop o de Effi, su ícono y su enlace son los de esa (6 nov 2026).
  const href = (item.rutas ?? []).find((r) => esActiva(pathname, r)) ?? item.href;
  const activo = esActiva(pathname, href);
  const Icono = ICONOS_PAGINA[href];
  // En rojo mientras haya un pedido o mercancía en puerto sin ver en esa entrada.
  const nuevos = urgentesDeMenu(pendientes.urgentes, item.href);
  return (
    <div className="flex items-center gap-0.5">
      <Link
        href={href}
        onClick={alNavegar}
        aria-current={activo ? "page" : undefined}
        className={`relative flex flex-1 items-center justify-between gap-2 rounded-md px-3 py-1.5 text-[13px] ${anilloFoco} ${
          nuevos ? "bg-riel-alerta text-white" : activo ? "bg-accent font-medium text-accent-foreground" : "text-foreground transition-colors hover:bg-muted"
        }`}
      >
        <span className="flex min-w-0 items-center gap-2">
          {Icono && <Icono className={`h-4 w-4 shrink-0 ${activo || nuevos ? "" : "text-muted-foreground"}`} />}
          {item.lineasMenu ? (
            <span className="flex min-w-0 flex-col leading-tight">
              <span className="truncate">{item.lineasMenu[0]}</span>
              <span className="truncate">{item.lineasMenu[1]}</span>
            </span>
          ) : (
            <span className="truncate">{item.label}</span>
          )}
        </span>
        {nuevos ? <MarcaNuevo cantidad={nuevos} /> : <ContadorMenu cantidad={cantidadDe({ ...item, href }, pendientes)} href={href} />}
      </Link>
      <FavoritoToggle href={href} activo={favoritos.includes(href)} />
    </div>
  );
}

/** La marca de una entrada en rojo: un punto blanco (no depende solo del color) y, para un lector de pantalla, cuántos hay sin ver. */
function MarcaNuevo({ cantidad }: { cantidad: number }) {
  return (
    <>
      <span aria-hidden="true" className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-white" />
      <span className="sr-only">, {cantidad === 1 ? "1 aviso nuevo" : `${cantidad} avisos nuevos`}</span>
    </>
  );
}

function Titulo({ children }: { children: ReactNode }) {
  return <h2 className="mb-1 px-3 text-[0.7rem] font-semibold tracking-wide text-muted-foreground uppercase">{children}</h2>;
}

function SubTitulo({ children }: { children: ReactNode }) {
  return <h3 className="mb-0.5 px-3 text-[0.68rem] font-medium tracking-wide text-muted-foreground">{children}</h3>;
}

type PropsPaginas = { pathname: string; favoritos: string[]; pendientes: PendientesMenu; alNavegar?: () => void };

/**
 * Páginas repartidas en grupos con título (Testing Lab: Fuentes, Selección…; Finanzas: Dirección, Tesorería…). Las que
 * no tienen grupo van primero, sin título. El título es un `h3` en un área sin frentes y un texto dentro de un frente
 * (que ya tiene su `h3`).
 */
function GruposDePaginas({ items, enFrente, ...resto }: PropsPaginas & { items: NavItem[]; enFrente: boolean }) {
  const grupos = agruparPaginas(items);
  const EtiquetaGrupo = enFrente ? "p" : "h3";
  return (
    <div className={`flex flex-col ${grupos.some((g) => g.grupo) ? "gap-3" : "gap-0.5"}`}>
      {grupos.map((g) => (
        <div key={g.grupo ?? "-"} role={g.grupo ? "group" : undefined} aria-label={g.grupo ?? undefined} className="flex flex-col gap-0.5">
          {g.grupo && (
            <EtiquetaGrupo className="m-0 px-3 pb-0.5 text-[0.65rem] font-semibold tracking-wide text-muted-foreground uppercase">
              {g.grupo}
            </EtiquetaGrupo>
          )}
          {g.items.map((item) => (
            <ItemPagina key={item.href} item={item} {...resto} />
          ))}
        </div>
      ))}
    </div>
  );
}

/**
 * Las páginas de un área. Si el área se reparte en frentes (Proveeduría, Gestión de tienda, Fulfillment) cada uno lleva su
 * subtítulo y el que no tiene páginas dice «Próximamente»; lo que no es de ningún frente va arriba, sin subtítulo. Dentro
 * de un frente, o de un área sin frentes, las páginas pueden ir en grupos con título (`grupo`).
 */
function PaginasDeArea({ area, items, limitado = false, ...resto }: PropsPaginas & { area: NavSection; items: NavItem[]; limitado?: boolean }) {
  if (!area.frentes) return <GruposDePaginas items={items} enFrente={false} {...resto} />;
  const generales = items.filter((i) => !i.frente);
  return (
    <div className="flex flex-col gap-3">
      {generales.length > 0 && <GruposDePaginas items={generales} enFrente={false} {...resto} />}
      {FRENTES.filter((f) => !area.soloFrentes || area.soloFrentes.includes(f.id))
        // Un frente sin páginas suyas simplemente no está; el «Próximamente» de un frente vacío por diseño es solo del acceso completo.
        .filter((f) => items.some((i) => i.frente === f.id) || (!limitado && !area.items.some((i) => i.frente === f.id)))
        .map((f) => {
        const delFrente = items.filter((i) => i.frente === f.id);
        return (
          <div key={f.id} role="group" aria-label={f.titulo}>
            <SubTitulo>{f.titulo}</SubTitulo>
            {delFrente.length > 0 ? (
              <GruposDePaginas items={delFrente} enFrente {...resto} />
            ) : (
              <p className="m-0 px-3 py-1 text-xs text-muted-foreground/70">Próximamente</p>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** Las páginas favoritas de la persona (los accesos rápidos), siempre a la vista. */
function Favoritos({ areas, favoritos, ...resto }: { areas: AreaVisible[]; favoritos: string[]; pathname: string; pendientes: PendientesMenu; alNavegar?: () => void }) {
  const todos = areas.flatMap((a) => a.items);
  // Un favorito de una de las tres Gestión de IDs se muestra en la entrada única del menú (sin repetirla si fijaron más de una).
  const fijados = favoritos
    .map((href) => todos.find((i) => i.href === href || i.rutas?.includes(href)))
    .filter((i, n, lista): i is NavItem => i !== undefined && lista.indexOf(i) === n);
  return (
    <section aria-label="Favoritos">
      <Titulo>Favoritos</Titulo>
      {fijados.length === 0 ? (
        <p className="px-3 text-xs text-muted-foreground">Marca una página con ☆ para tenerla aquí.</p>
      ) : (
        <div className="flex flex-col gap-0.5">
          {fijados.map((item) => (
            <ItemPagina key={item.href} item={item} favoritos={favoritos} {...resto} />
          ))}
        </div>
      )}
    </section>
  );
}

/** Baby Yoda: el cerebro que aprenderá de la operación. Por ahora solo anuncia que viene. */
function BabyYoda() {
  return (
    <section aria-label="Baby Yoda">
      <Titulo>Baby Yoda</Titulo>
      <div className="flex flex-col items-center gap-2 rounded-lg border border-border px-3 py-5 text-center">
        <BabyYodaIcon className="h-10 w-10 text-foreground-soft" />
        <p className="m-0 text-sm font-medium text-foreground">Próximamente</p>
        <figure className="m-0 flex flex-col gap-1">
          <blockquote className="m-0 text-xs text-muted-foreground italic">«Mucho que aprender todavía tienes, joven padawan»</blockquote>
          <figcaption className="text-xs font-medium text-foreground-soft">— Baby Yoda</figcaption>
        </figure>
      </div>
    </section>
  );
}

/** Lo que aún no se puede abrir, recogido para no ocupar lugar en el menú. */
function Proximamente({ className = "" }: { className?: string }) {
  return (
    <details className={`group ${className}`}>
      <summary className={`cursor-pointer rounded px-3 py-1 text-xs text-muted-foreground hover:text-foreground ${anilloFoco}`}>
        Próximamente ({PRONTO_NAV.length})
      </summary>
      <ul className="m-0 mt-1 flex list-none flex-col gap-0.5 p-0">
        {PRONTO_NAV.map((nombre) => (
          <li key={nombre} className="flex items-center justify-between rounded-md px-3 py-1.5 text-[13px] text-muted-foreground/70">
            {nombre}
            <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">Pronto</span>
          </li>
        ))}
      </ul>
    </details>
  );
}

/** El foco sobre el riel negro: anillo blanco (el de siempre es casi negro y no se vería). */
const anilloRiel = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-riel";
const claseRielBoton = `flex w-full flex-col items-center gap-1.5 rounded-lg px-0.5 py-2 text-center text-[0.65rem] leading-tight ${anilloRiel}`;
/** Elegida: texto blanco y el halo de color detrás del ícono; las demás, gris claro que se aclara al pasar. */
const claseRiel = (seleccionada: boolean) => `${claseRielBoton} ${seleccionada ? "font-semibold text-white" : "text-riel-texto hover:bg-riel-hover hover:text-white"}`;

/** El ícono de un botón del riel, con el halo de color si es el elegido y la pastilla de pendientes en su esquina. */
function IconoRiel({ Icono, seleccionada, cantidad = 0, punto = false, enRojo = false }: { Icono: (typeof SECTION_ICONS)[string]; seleccionada: boolean; cantidad?: number; punto?: boolean; enRojo?: boolean }) {
  return (
    <span className="relative inline-flex">
      {seleccionada && !enRojo && <span aria-hidden="true" className="brillo-riel" />}
      <Icono className="relative h-5 w-5" />
      <ContadorSobreIcono cantidad={cantidad} claro={enRojo} />
      {punto && !cantidad && <span aria-hidden="true" className="absolute -top-0.5 -right-1 h-2 w-2 rounded-full bg-primario ring-2 ring-riel" />}
    </span>
  );
}

/**
 * Menú de escritorio: un riel negro de esquinas redondeadas, separado del borde, con las áreas de trabajo y, al lado, el panel
 * con las páginas del área elegida, las fijadas y lo que viene. Pulsar un área solo cambia el panel; no sale de la
 * página. Al navegar, el panel pasa solo al área de la nueva página. El panel se puede ocultar para ganar ancho.
 */
function RielYPanel({
  areas,
  modulosPermitidos,
  favoritos,
  pendientes,
  verActualizaciones,
  verDatos,
}: {
  areas: NavSection[];
  modulosPermitidos?: string[] | null;
  favoritos: string[];
  pendientes: PendientesMenu;
  /** Solo para `REVISAN_CAMBIOS`: la fecha del último cambio del sistema (botón «Cambios»); null = no se dibuja. */
  /** Solo para `REVISAN_CAMBIOS`: el botón «Cambios» (Actualizaciones del sistema). */
  verActualizaciones: boolean;
  /** «Actualizar datos» (19 nov 2026): para quien ve alguna de sus fuentes. */
  verDatos: boolean;
}) {  const { principal } = useListasEspacio();

  const pathname = usePathname();
  const visibles = areasVisibles(areas, modulosPermitidos);
  const limitado = tieneAccesoLimitado(areas, modulosPermitidos);
  // Las áreas «ocultas» (Avisos) no tienen botón en el riel: tienen el suyo abajo.
  const delRiel = visibles.filter((v) => !v.area.oculta);
  const deLaRuta = encontrarSeccionActiva(pathname, visibles.map((v) => ({ ...v.area, items: v.items })));
  const activa = deLaRuta && delRiel.some((v) => v.area.title === deLaRuta) ? deLaRuta : (delRiel[0]?.area.title ?? null);
  // El área que se pulsó vale solo mientras se esté en la misma página: al navegar, manda la de la página nueva.
  const [elegida, setElegida] = useState<{ ruta: string; titulo: string } | null>(null);
  const guardado = almacen(CLAVE_PANEL, "local");
  const panelOculto = useSyncExternalStore(guardado.suscribir, guardado.leer, () => "") === "cerrado";

  const titulo = elegida && elegida.ruta === pathname ? elegida.titulo : activa;
  const verFavoritos = titulo === "Favoritos";
  const verYoda = !limitado && titulo === "Baby Yoda";
  const verAyuda = titulo === "Ayuda";
  const mostrada = delRiel.find((v) => v.area.title === titulo) ?? delRiel[0];
  const puedeConfigurar = puedeVer(modulosPermitidos, "/configuracion");
  // Avisos lo ve todo el mundo: ahí están las actualizaciones del sistema y los avisos «Para ti» (31 oct 2026).
  const puedeVerAvisos = true;
  const cambiosNuevos = pendientes.novedades > 0;
  const urgente = hayUrgentes(pendientes.urgentes);

  function elegir(nombre: string) {
    setElegida({ ruta: pathname, titulo: nombre });
    if (panelOculto) guardado.guardar("");
  }

  // Los botones de las áreas no llevan pastilla de pendientes: el número se ve en la página que los genera (en el panel).
  function botonRiel(nombre: string, seleccionada: boolean, Icono: (typeof SECTION_ICONS)[string]) {
    return (
      <button
        key={nombre}
        type="button"
        aria-pressed={seleccionada}
        onClick={() => elegir(nombre)}
        className={claseRiel(seleccionada)}
      >
        <IconoRiel Icono={Icono} seleccionada={seleccionada} />
        <span>{nombre}</span>
      </button>
    );
  }

  return (
    <>
      <nav aria-label="Áreas del menú" className="m-1.5 flex w-20 shrink-0 flex-col items-center gap-1 rounded-2xl bg-riel px-1 py-2.5">
        <Link href="/" aria-label={principal ? "Ecomfive, ir al inicio" : "Ir al inicio"} className={`mb-2 flex h-9 w-full items-center justify-center rounded ${anilloRiel}`}>
          <LogoEspacioActual tono="blanco" claseEcomfive="h-3 w-auto" claseX="h-9 w-auto" />
        </Link>
        <div className="mb-1 w-full [&>span]:w-full">
        <Tooltip texto={panelOculto ? "Mostrar panel" : "Ocultar panel"}>
          <button
            type="button"
            aria-expanded={!panelOculto}
            aria-label={panelOculto ? "Mostrar el panel de páginas" : "Ocultar el panel de páginas"}
            onClick={() => guardado.guardar(panelOculto ? "" : "cerrado")}
            className={claseRiel(false)}
          >
            <ToggleIcon className="h-5 w-5" />
          </button>
        </Tooltip>
        </div>
        {/* «Avisos» va arriba (26 nov 2026: abajo pasaba desapercibido) y se pone rojo con un pedido o mercancía en puerto. */}
        {puedeVerAvisos && (
          <Link
            href="/notificaciones"
            aria-current={pathname === "/notificaciones" ? "page" : undefined}
            className={urgente ? `${claseRielBoton} bg-riel-alerta font-semibold text-white` : claseRiel(pathname === "/notificaciones")}
          >
            <IconoRiel Icono={AvisosIcon} seleccionada={pathname === "/notificaciones"} cantidad={pendientes.total} enRojo={urgente} />
            <span>Avisos</span>
            {urgente && (
              <>
                <span aria-hidden="true" className="rounded bg-white px-1 text-[0.6rem] font-semibold text-riel-alerta">
                  Nuevo
                </span>
                <span className="sr-only">. {textoDeUrgentes(pendientes.urgentes)}</span>
              </>
            )}
          </Link>
        )}
        {delRiel.map((v, i) => {
          const Icono = SECTION_ICONS[v.area.title] ?? DashboardIcon;
          const boton = botonRiel(v.area.title, !verFavoritos && !verYoda && !verAyuda && v.area.title === mostrada?.area.title, Icono);
          // «Favoritos» va justo después del primer botón, como acceso propio.
          return i === 0 ? (
            <Fragment key={v.area.title}>
              {boton}
              {botonRiel("Favoritos", verFavoritos, SECTION_ICONS.Favoritos)}
              {!limitado && botonRiel("Baby Yoda", verYoda, BabyYodaIcon)}
            </Fragment>
          ) : (
            boton
          );
        })}
        <div className="mt-auto flex w-full flex-col gap-0.5">
          {botonRiel("Ayuda", verAyuda, AyudaIcon)}
          {verDatos && (
            <Link
              href="/actualizar-datos"
              aria-current={pathname === "/actualizar-datos" ? "page" : undefined}
              aria-label="Actualizar datos"
              className={claseRiel(pathname === "/actualizar-datos")}
            >
              <IconoRiel Icono={ActualizarIcon} seleccionada={pathname === "/actualizar-datos"} />
              <span>Datos</span>
            </Link>
          )}
          {verActualizaciones && (
            <Link
              href="/actualizaciones"
              aria-current={pathname === "/actualizaciones" ? "page" : undefined}
              aria-label={cambiosNuevos ? "Cambios del sistema: hay cambios nuevos" : "Cambios del sistema"}
              className={claseRiel(pathname === "/actualizaciones")}
            >
              <IconoRiel Icono={HistorialIcon} seleccionada={pathname === "/actualizaciones"} punto={cambiosNuevos} />
              <span>Cambios</span>
            </Link>
          )}
          {puedeConfigurar && (
            <Link
              href="/configuracion"
              aria-current={pathname === "/configuracion" ? "page" : undefined}
              className={claseRiel(pathname === "/configuracion")}
            >
              <IconoRiel Icono={AjustesIcon} seleccionada={pathname === "/configuracion"} />
              <span>Ajustes</span>
            </Link>
          )}
        </div>
      </nav>

      {!panelOculto && (verFavoritos || verYoda || verAyuda || mostrada) && (
        <nav
          aria-label={verFavoritos ? "Páginas favoritas" : verYoda ? "Baby Yoda" : verAyuda ? "Ayuda" : `Páginas de ${mostrada?.area.title}`}
          className="relative flex w-60 shrink-0 flex-col gap-4 overflow-y-auto border-r border-border bg-card p-2.5"
        >
          <div className="absolute right-1.5 top-1.5 z-10">
            <Tooltip texto="Ocultar panel">
              <button
                type="button"
                aria-label="Ocultar el panel de páginas"
                onClick={() => guardado.guardar("cerrado")}
                className={`flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground ${anilloFoco}`}
              >
                <ContraerIcon className="h-4 w-4" />
              </button>
            </Tooltip>
          </div>
          {verAyuda ? (
            <PanelAyuda pathname={pathname} />
          ) : verYoda ? (
            <BabyYoda />
          ) : verFavoritos ? (
            <Favoritos areas={visibles} favoritos={favoritos} pathname={pathname} pendientes={pendientes} />
          ) : (
            mostrada && (
              <section aria-label={mostrada.area.panel ?? mostrada.area.title}>
                <Titulo>{mostrada.area.panel ?? mostrada.area.title}</Titulo>
                <PaginasDeArea area={mostrada.area} items={mostrada.items} limitado={limitado} pathname={pathname} favoritos={favoritos} pendientes={pendientes} />
              </section>
            )
          )}
          {!verAyuda && !limitado && <Proximamente className="mt-auto" />}
        </nav>
      )}
    </>
  );
}

/** Menú de móvil: todas las áreas, una debajo de la otra (sin acordeones), con los favoritos arriba. */
function ListaMovil({
  areas,
  modulosPermitidos,
  favoritos,
  pendientes,
  alNavegar,
  verActualizaciones,
  verDatos,
}: {
  areas: NavSection[];
  modulosPermitidos?: string[] | null;
  favoritos: string[];
  pendientes: PendientesMenu;
  alNavegar: () => void;
  /** Solo para `REVISAN_CAMBIOS`: el botón «Cambios» (Actualizaciones del sistema). */
  verActualizaciones: boolean;
  /** «Actualizar datos» (19 nov 2026): para quien ve alguna de sus fuentes. */
  verDatos: boolean;
}) {
  const pathname = usePathname();
  const visibles = areasVisibles(areas, modulosPermitidos);
  const limitado = tieneAccesoLimitado(areas, modulosPermitidos);
  const cambiosNuevos = pendientes.novedades > 0;
  const urgente = hayUrgentes(pendientes.urgentes);
  return (
    <nav aria-label="Menú principal" className="flex flex-1 flex-col gap-4 overflow-y-auto p-2.5">
      <section aria-label="Avisos">
        <Titulo>Avisos</Titulo>
        <Link
          href="/notificaciones"
          onClick={alNavegar}
          aria-current={pathname === "/notificaciones" ? "page" : undefined}
          className={`flex items-center justify-between gap-2 rounded-md px-3 py-1.5 text-[13px] ${anilloFoco} ${urgente ? "bg-riel-alerta font-semibold text-white" : pathname === "/notificaciones" ? "bg-accent font-medium text-accent-foreground" : "hover:bg-muted"}`}
        >
          Centro de notificaciones
          {urgente ? (
            <>
              <span aria-hidden="true" className="rounded-full bg-white px-1.5 py-0.5 text-xs leading-none font-semibold text-riel-alerta">
                Nuevo
              </span>
              <span className="sr-only">. {textoDeUrgentes(pendientes.urgentes)}</span>
            </>
          ) : (
            <ContadorMenu cantidad={pendientes.total} />
          )}
        </Link>
      </section>
      <Favoritos areas={visibles} favoritos={favoritos} pathname={pathname} pendientes={pendientes} alNavegar={alNavegar} />
      {visibles
        .filter((v) => !v.area.oculta)
        .map((v) => (
          <section key={v.area.title} aria-label={v.area.panel ?? v.area.title}>
            <Titulo>{v.area.panel ?? v.area.title}</Titulo>
            <PaginasDeArea area={v.area} items={v.items} limitado={limitado} pathname={pathname} favoritos={favoritos} pendientes={pendientes} alNavegar={alNavegar} />
          </section>
        ))}
      {verDatos && (
        <section aria-label="Actualizar datos">
          <Titulo>Datos</Titulo>
          <Link
            href="/actualizar-datos"
            onClick={alNavegar}
            aria-current={pathname === "/actualizar-datos" ? "page" : undefined}
            className={`flex items-center gap-2 rounded-md px-3 py-1.5 text-[13px] ${anilloFoco} ${pathname === "/actualizar-datos" ? "bg-accent font-medium text-accent-foreground" : "hover:bg-muted"}`}
          >
            <ActualizarIcon className="h-4 w-4 text-muted-foreground" />
            Actualizar datos
          </Link>
        </section>
      )}
      {verActualizaciones && (
        <section aria-label="Cambios del sistema">
          <Titulo>Cambios</Titulo>
          <Link
            href="/actualizaciones"
            onClick={alNavegar}
            aria-current={pathname === "/actualizaciones" ? "page" : undefined}
            className={`flex items-center gap-2 rounded-md px-3 py-1.5 text-[13px] ${anilloFoco} ${pathname === "/actualizaciones" ? "bg-accent font-medium text-accent-foreground" : "hover:bg-muted"}`}
          >
            <HistorialIcon className="h-4 w-4 text-muted-foreground" />
            Actualizaciones del sistema
            {cambiosNuevos && (
              <span className="ml-auto inline-flex items-center gap-1 text-[11px] font-medium text-primario">
                <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-primario" />
                Nuevo
              </span>
            )}
          </Link>
        </section>
      )}
      {puedeVer(modulosPermitidos, "/configuracion") && (
        <section aria-label="Sistema">
          <Titulo>Sistema</Titulo>
          <Link
            href="/configuracion"
            onClick={alNavegar}
            aria-current={pathname === "/configuracion" ? "page" : undefined}
            className={`flex items-center gap-2 rounded-md px-3 py-1.5 text-[13px] ${anilloFoco} ${pathname === "/configuracion" ? "bg-accent font-medium text-accent-foreground" : "hover:bg-muted"}`}
          >
            <ConfiguracionIcon className="h-4 w-4 text-muted-foreground" />
            Configuración
          </Link>
        </section>
      )}
      <section aria-label="Ayuda">
        <Titulo>Ayuda</Titulo>
        <Link
          href="/ayuda"
          onClick={alNavegar}
          aria-current={pathname.startsWith("/ayuda") ? "page" : undefined}
          className={`flex items-center gap-2 rounded-md px-3 py-1.5 text-[13px] ${anilloFoco} ${pathname.startsWith("/ayuda") ? "bg-accent font-medium text-accent-foreground" : "hover:bg-muted"}`}
        >
          <AyudaIcon className="h-4 w-4 text-muted-foreground" />
          Centro de ayuda
        </Link>
      </section>
      {!limitado && <Proximamente />}
    </nav>
  );
}

function Resuelto({ pendientes, children }: { pendientes: Promise<PendientesMenu>; children: (p: PendientesMenu) => ReactNode }) {
  // Los avisos «Para ti» y las tareas se vuelven a preguntar solos cada 30 s: el número del menú se actualiza sin cambiar de página.
  const { vivos } = usePendientesVivos();
  return <>{children(conPendientesVivos(use(pendientes), vivos))}</>;
}

/**
 * El menú sale de inmediato y los contadores llegan cuando la consulta termina: la promesa la crea el layout sin
 * esperarla, así contar pendientes no retrasa la carga de ninguna página. Mientras tanto se dibuja el mismo menú sin
 * contadores (las pastillas están al final de cada fila: no mueve nada).
 */
function ConPendientes({ pendientes, children }: { pendientes: Promise<PendientesMenu>; children: (p: PendientesMenu) => ReactNode }) {
  return (
    <Suspense fallback={<>{children(SIN_PENDIENTES)}</>}>
      <Resuelto pendientes={pendientes}>{children}</Resuelto>
    </Suspense>
  );
}

export function Sidebar({
  modulosPermitidos,
  areas,
  favoritos,
  pendientes,
  verActualizaciones = false,
  verDatos = false,
}: {
  modulosPermitidos?: string[] | null;
  areas: NavSection[];
  favoritos: string[];
  pendientes: Promise<PendientesMenu>;
  /** Solo para `REVISAN_CAMBIOS`: la fecha del último cambio del sistema (botón «Cambios»). */
  verActualizaciones?: boolean;
  /** «Actualizar datos» (19 nov 2026): para quien ve alguna de sus fuentes. */
  verDatos?: boolean;
}) {
  const [movilAbierto, setMovilAbierto] = useState(false);

  return (
    <>
      {/* Riel y panel — escritorio */}
      <aside data-sin-imprimir className="sticky top-0 hidden h-screen shrink-0 md:flex">
        <ConPendientes pendientes={pendientes}>
          {(p) => <RielYPanel areas={areas} modulosPermitidos={modulosPermitidos} favoritos={favoritos} pendientes={p} verActualizaciones={verActualizaciones} verDatos={verDatos} />}
        </ConPendientes>
      </aside>

      {/* Botón hamburguesa — móvil */}
      <ConPendientes pendientes={pendientes}>
        {(p) => {
          const urgente = hayUrgentes(p.urgentes);
          return (
            <button
              type="button"
              aria-label={urgente ? `Abrir menú. ${textoDeUrgentes(p.urgentes)}` : "Abrir menú"}
              data-sin-imprimir
              onClick={() => setMovilAbierto(true)}
              className={`fixed top-3 left-3 z-40 rounded-md p-2 shadow-sm transition-colors md:hidden ${urgente ? "bg-riel-alerta text-white" : "bg-card text-muted-foreground hover:bg-muted hover:text-foreground"} ${anilloFoco}`}
            >
              <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" d="M4 6h16M4 12h16M4 18h16" />
              </svg>
            </button>
          );
        }}
      </ConPendientes>

      {/* Cajón — móvil */}
      {movilAbierto && (
        <div className="fixed inset-0 z-50 flex md:hidden">
          <div role="dialog" aria-modal="true" aria-label="Menú" className="flex w-72 max-w-[85vw] flex-col bg-card shadow-xl">
            <div className="flex items-center justify-between border-b border-border px-3 py-3">
              <LogoEspacioActual tono="rojo" alt="Logo" claseEcomfive="h-5 w-auto" claseX="h-8 w-auto" />
              <button
                type="button"
                aria-label="Cerrar menú"
                onClick={() => setMovilAbierto(false)}
                className={`rounded-md p-1 text-muted-foreground transition-colors hover:bg-muted ${anilloFoco}`}
              >
                <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
            </div>
            <ConPendientes pendientes={pendientes}>
              {(p) => (
                <ListaMovil areas={areas} modulosPermitidos={modulosPermitidos} favoritos={favoritos} pendientes={p} alNavegar={() => setMovilAbierto(false)} verActualizaciones={verActualizaciones} verDatos={verDatos} />
              )}
            </ConPendientes>
          </div>
          <button aria-label="Cerrar menú" onClick={() => setMovilAbierto(false)} className="flex-1 bg-black/30" />
        </div>
      )}
    </>
  );
}
