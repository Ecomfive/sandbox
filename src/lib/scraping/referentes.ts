// Proveedores referentes › de dónde salen sus productos (29 dic 2026, pedido de Hernán: «¿qué necesitamos para que eso se actualice solo?»).
// Cada lectura de Competencia (todo el catálogo de Dropi del país, `guardarCompetencia`) ya trae los productos de los proveedores que se siguen, con
// su precio y stock: aquí se arma qué guardar en Scraping con eso, sin leer Dropi otra vez. El historial (lo que bajó el stock, los precios) se copia del
// de la competencia con su fecha, así las ventas estimadas de 30 días salen completas aunque el proveedor llevara semanas sin buscarse.
// Sin base ni red, con prueba. Lo guarda `sincronizar-referentes.ts`.

import { comparar, esPrivado, mejorPareja, STOCK_AGOTADO, type Evento, type ProductoGuardado, type ProductoVisto, type TipoEvento } from "./comparar";

/** Los días que miran las ventas estimadas: de más atrás no se copia historial. */
export const DIAS_HISTORIAL = 30;

/** Los países de los que se lee todo el catálogo de Dropi (Competencia): los proveedores de otros no se pueden actualizar así. */
export const PAISES_CON_CATALOGO = ["mx", "pa", "cr"] as const;
export const tieneCatalogo = (pais: string) => (PAISES_CON_CATALOGO as readonly string[]).includes(pais);

export interface LecturaCatalogo {
  id: string;
  /** ISO. */
  inicio: string;
}

export interface GuardadoReferente extends ProductoGuardado {
  huella: string | null;
  vinculadoA: string | null;
  vinculoSeguro: boolean;
}

/** Un producto del proveedor en el catálogo guardado de la competencia. */
export interface ProductoCatalogo extends Omit<ProductoVisto, "privado" | "fotos" | "videos" | "descripcionLargo"> {
  huella: string | null;
  estado: "activo" | "desaparecido";
  primeraVez: string;
  ultimaVez: string;
}

export interface EventoCatalogo {
  dropiId: number;
  lecturaId: string | null;
  fecha: string;
  evento: string;
  precio: number | null;
  stock: number | null;
  precioAntes: number | null;
  stockAntes: number | null;
}

export interface EventoReferente extends Evento {
  dropiId: number;
  fecha: string;
  /** Salió de la última lectura: es lo que cambió «desde la búsqueda anterior». */
  deLaUltima: boolean;
}

const ms = (iso: string) => Date.parse(iso);
const COPIABLES = new Set<string>(["primera_vez", "precio", "stock", "reaparecio", "desaparecio"]);

/**
 * Las lecturas por copiar (de la más vieja a la más nueva): las que vinieron después de la última búsqueda terminada del proveedor y caben en los últimos
 * 30 días. `conStock`: si lo que bajó el stock pasó entero dentro de los 30 días, o sea, si la lectura anterior también cabe. La primera lectura después de un
 * mes parado junta la baja de todo ese mes en un solo día: contarla inflaría las ventas.
 */
export function lecturasPorCopiar(lecturas: LecturaCatalogo[], ultimaBusqueda: string | null, ahora: string): (LecturaCatalogo & { conStock: boolean })[] {
  const desde = ms(ahora) - DIAS_HISTORIAL * 86_400_000;
  const orden = [...lecturas].sort((a, b) => ms(a.inicio) - ms(b.inicio));
  return orden
    .map((l, i) => ({ ...l, conStock: i > 0 && ms(orden[i - 1].inicio) >= desde }))
    .filter((l) => ms(l.inicio) >= desde && (ultimaBusqueda === null || ms(l.inicio) > ms(ultimaBusqueda)));
}

export interface PlanReferente {
  /** Los que hoy publica y no se habían visto, con la fecha en que aparecieron en el catálogo. */
  nuevos: (ProductoCatalogo & { privado: boolean })[];
  siguen: (ProductoCatalogo & { privado: boolean; id: string })[];
  desaparecidos: { id: string; motivo: "agotado" | "desconocido" | "privatizado" }[];
  historial: EventoReferente[];
  cuentas: { vistos: number; nuevos: number; desaparecidos: number; cambiosPrecio: number; cambiosStock: number; privados: number };
}

/** Qué guardar de un proveedor, o `null` si no tiene ningún producto en el catálogo (no se toca nada: puede ser otro id o que ya no publique). */
export function planReferente(d: {
  proveedor: string;
  guardados: GuardadoReferente[];
  catalogo: ProductoCatalogo[];
  eventos: EventoCatalogo[];
  /** Las de `lecturasPorCopiar`. */
  lecturas: (LecturaCatalogo & { conStock: boolean })[];
  ahora: string;
}): PlanReferente | null {
  const activos = d.catalogo.filter((c) => c.estado === "activo").map((c) => ({ ...c, privado: esPrivado(c.nombre, false) }));
  if (!activos.length) return null;
  const enCatalogo = new Map(d.catalogo.map((c) => [c.dropiId, c]));
  const guardadoDe = new Map(d.guardados.map((g) => [g.dropiId, g]));
  const r = comparar(d.guardados, activos, d.proveedor);

  const nuevos = activos.filter((a) => !guardadoDe.has(a.dropiId));
  const siguen = activos.flatMap((a) => (guardadoDe.has(a.dropiId) ? [{ ...a, id: guardadoDe.get(a.dropiId)!.id }] : []));
  // El motivo, con el último stock que vio el catálogo (el guardado aquí puede ser de hace semanas).
  const dropiDe = new Map(d.guardados.map((g) => [g.id, g.dropiId]));
  const desaparecidos = r.desaparecidos.map((x) => {
    const stock = enCatalogo.get(dropiDe.get(x.id)!)?.stock ?? null;
    return { ...x, motivo: x.motivo === "desconocido" && stock !== null && stock <= STOCK_AGOTADO ? ("agotado" as const) : x.motivo };
  });

  const lectura = new Map(d.lecturas.map((l) => [l.id, l]));
  const ultima = d.lecturas.at(-1)?.inicio ?? null;
  const conocidos = new Set([...guardadoDe.keys(), ...activos.map((a) => a.dropiId)]);
  const vistos = new Set<string>();
  const historial: EventoReferente[] = [];
  for (const e of [...d.eventos].sort((a, b) => ms(a.fecha) - ms(b.fecha))) {
    const l = e.lecturaId ? lectura.get(e.lecturaId) : undefined;
    if (!l || !COPIABLES.has(e.evento) || !conocidos.has(e.dropiId)) continue;
    if (e.evento === "stock" && !l.conStock) continue;
    // «Primera vez» solo de lo que aquí tampoco se había visto.
    if (e.evento === "primera_vez" && guardadoDe.has(e.dropiId)) continue;
    // Una misma lectura procesada dos veces a la vez deja el mismo cambio repetido: se cuenta una.
    const clave = [e.dropiId, e.evento, l.inicio, e.precioAntes, e.precio, e.stockAntes, e.stock].join("|");
    if (vistos.has(clave)) continue;
    vistos.add(clave);
    historial.push({
      dropiId: e.dropiId,
      fecha: e.fecha,
      deLaUltima: l.inicio === ultima,
      evento: e.evento as TipoEvento,
      precio: e.precio,
      stock: e.stock,
      precio_antes: e.precioAntes,
      stock_antes: e.stockAntes,
      detalle: e.evento !== "desaparecio" ? null : e.stockAntes !== null && e.stockAntes <= STOCK_AGOTADO ? "Se agotó" : "Dejó de aparecer",
    });
  }
  // Lo que ya no está y el catálogo no anotó en estas lecturas (desapareció antes de los 30 días): queda con la fecha de hoy.
  const yaAnotado = new Set(historial.filter((h) => h.evento === "desaparecio").map((h) => h.dropiId));
  for (const x of desaparecidos) {
    const dropiId = dropiDe.get(x.id)!;
    if (!yaAnotado.has(dropiId)) historial.push({ ...x.evento, detalle: x.motivo === "agotado" ? "Se agotó" : x.evento.detalle, dropiId, fecha: d.ahora, deLaUltima: true });
  }
  return { nuevos, siguen, desaparecidos: desaparecidos.map(({ id, motivo }) => ({ id, motivo })), historial, cuentas: r.cuentas };
}

/** El producto con foto de cada privado, por el nombre (seguro se vincula solo; si no, queda como sugerencia). Solo los que cambian. */
export function vinculosPrivados(
  productos: { id: string; nombre: string; privado: boolean }[],
  guardados: Map<string, { vinculadoA: string | null; vinculoSeguro: boolean }>,
  proveedor: string,
): { id: string; vinculadoA: string | null; parecido: number | null; seguro: boolean }[] {
  const conFoto = productos.filter((p) => !p.privado).map((p) => ({ id: p.id, nombre: p.nombre }));
  return productos
    .filter((p) => p.privado)
    .flatMap((p) => {
      const pareja = mejorPareja(p.nombre, conFoto, proveedor);
      const antes = guardados.get(p.id);
      const seguro = !!pareja?.seguro;
      if ((antes?.vinculadoA ?? null) === (pareja?.id ?? null) && (antes?.vinculoSeguro ?? false) === seguro) return [];
      return [{ id: p.id, vinculadoA: pareja?.id ?? null, parecido: pareja ? Math.round(pareja.parecido * 100) : null, seguro }];
    });
}
