// Las fotos de los depósitos del cierre (31 dic 2026, pedido de María José: al salir de Cierre del día, las fotos y «Hice un solo depósito» volvían vacías).
// Cada foto se guarda apenas se elige, antes de enviar el cierre. El nombre del archivo dice de qué tienda es y si vale para Oferfy y Kenku juntas; la más
// nueva de cada tienda es la que cuenta. Puro, con prueba.

/** «Deimibel Zona 5» → «deimibel-zona-5»: parte de una ruta del almacén. */
export const enRuta = (t: string) =>
  t
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "") || "sin-nombre";

/** La carpeta de un cierre: cada carga (Ciudad, Zona 5) tiene la suya. */
export const carpetaDepositos = (cuentaId: string, dia: string, courier: string) => `cierres/${cuentaId}/${dia}/${enRuta(courier)}`;

export const nombreDeposito = (tienda: string, junto: boolean, ms: number, ext: string) => `${enRuta(tienda)}.${junto ? "junto" : "solo"}.${ms}.${ext}`;

export interface FotoDeposito {
  /** El nombre del archivo dentro de la carpeta. */
  nombre: string;
  junto: boolean;
}

/** La última foto de cada tienda (por su nombre en la ruta). Lo que no tenga la forma esperada se ignora. */
export function ultimasFotos(nombres: readonly string[]): Map<string, FotoDeposito> {
  const res = new Map<string, FotoDeposito & { ms: number }>();
  for (const nombre of nombres) {
    const m = /^([a-z0-9-]+)\.(junto|solo)\.(\d{10,16})\.[a-z0-9]{2,5}$/.exec(nombre);
    if (!m) continue;
    const ms = Number(m[3]);
    const ya = res.get(m[1]);
    if (!ya || ms > ya.ms) res.set(m[1], { nombre, junto: m[2] === "junto", ms });
  }
  return new Map([...res].map(([k, { nombre, junto }]) => [k, { nombre, junto }]));
}
