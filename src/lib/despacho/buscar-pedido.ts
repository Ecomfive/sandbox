// App del delivery › buscar un pedido en «Mi ruta» (29 dic 2026, pedido de Hernán: con 70+ pedidos al día había que bajar mucho para encontrar uno).
// Lo puro, con prueba: busca en el número (también los de una entrega con varios pedidos), la tienda, los productos, el nombre, la dirección, la zona
// y el teléfono del cliente. Sin tildes ni mayúsculas; cada palabra tiene que aparecer (en cualquier campo). Si se escriben solo números, también
// se buscan dentro del teléfono sin espacios ni guiones.

/** Lo que se mira de cada pedido (un subconjunto de `PedidoRuta`, para poder probarlo sin la base). */
export interface PedidoBuscable {
  numero: string;
  tienda: string | null;
  tiendaTitulo?: string | null;
  productos: string[];
  cliente: { nombre: string | null; telefono: string | null; direccion: string | null; corregimiento: string | null } | null;
  pedidosEntrega?: { numero: string; tiendaTitulo: string; lineas: { nombre: string }[] }[] | null;
}

/** Minúsculas, sin tildes y con un solo espacio. */
export const normalizarBusqueda = (t: string | null | undefined): string =>
  (t ?? "")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

const soloDigitos = (t: string | null | undefined) => (t ?? "").replace(/\D/g, "");

function textoDe(p: PedidoBuscable): string {
  const partes = [
    p.numero,
    p.tienda,
    p.tiendaTitulo,
    ...p.productos,
    p.cliente?.nombre,
    p.cliente?.direccion,
    p.cliente?.corregimiento,
    p.cliente?.telefono,
    ...(p.pedidosEntrega ?? []).flatMap((x) => [x.numero, x.tiendaTitulo, ...x.lineas.map((l) => l.nombre)]),
  ];
  return normalizarBusqueda(partes.filter(Boolean).join(" · "));
}

/** ¿El pedido coincide con lo escrito? Vacío = sí. «#150219» y «150219» buscan lo mismo. */
export function coincideBusqueda(p: PedidoBuscable, consulta: string): boolean {
  const q = normalizarBusqueda(consulta).replace(/#/g, "");
  if (!q) return true;
  const texto = textoDe(p);
  const palabras = q.split(" ").filter(Boolean);
  if (palabras.every((w) => texto.includes(w))) return true;
  // Solo números (un teléfono escrito con o sin espacios): dentro del teléfono sin separadores.
  const digitos = soloDigitos(q);
  return digitos.length >= 3 && /^[\d\s+()-]+$/.test(q) && soloDigitos(p.cliente?.telefono).includes(digitos);
}
