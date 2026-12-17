// Días festivos por país, para el aviso de principio de año (17 dic 2026, pedido de Jhokser). Por ahora Panamá, Venezuela, Chile y Costa Rica; el año se agrega aquí.
// Las fechas de 2027 salen de calendarios publicados en diciembre de 2026 (medios y sitios de calendarios, no de la Gaceta ni del Diario Oficial): lo que una fuente da distinto
// o está por confirmar lleva `tipo: "confirmar"` y su nota. Cuando el gobierno publique el calendario oficial, se corrige aquí.

export type CodigoPaisFestivo = "PA" | "VE" | "CL" | "CR";

/** `feriado` = día libre de ley; `bancario` = los bancos cierran pero no es feriado laboral; `confirmar` = las fuentes no coinciden o falta la publicación oficial. */
export type TipoFestivo = "feriado" | "bancario" | "confirmar";

export interface Festivo {
  /** AAAA-MM-DD. */
  fecha: string;
  nombre: string;
  tipo: TipoFestivo;
  nota?: string;
}

export const PAISES_FESTIVOS: { codigo: CodigoPaisFestivo; nombre: string; gentilicio: string }[] = [
  { codigo: "PA", nombre: "Panamá", gentilicio: "panameños" },
  { codigo: "VE", nombre: "Venezuela", gentilicio: "venezolanos" },
  { codigo: "CL", nombre: "Chile", gentilicio: "chilenos" },
  { codigo: "CR", nombre: "Costa Rica", gentilicio: "costarricenses" },
];

const f = (fecha: string, nombre: string, tipo: TipoFestivo = "feriado", nota?: string): Festivo => ({ fecha, nombre, tipo, ...(nota ? { nota } : {}) });

const PANAMA_2027: Festivo[] = [
  f("2027-01-01", "Año Nuevo"),
  f("2027-01-09", "Día de los Mártires"),
  f("2027-02-08", "Lunes de Carnaval", "confirmar", "No es feriado de ley: según el año el Ministerio de Trabajo lo da como descanso."),
  f("2027-02-09", "Martes de Carnaval"),
  f("2027-03-26", "Viernes Santo"),
  f("2027-05-01", "Día del Trabajo"),
  f("2027-11-03", "Separación de Panamá de Colombia"),
  f("2027-11-04", "Día de la Bandera"),
  f("2027-11-05", "Primer Grito de Independencia (Colón)", "confirmar", "Algunas fuentes lo limitan a la provincia de Colón."),
  f("2027-11-10", "Primer Grito de Independencia (Villa de Los Santos)"),
  f("2027-11-28", "Independencia de España"),
  f("2027-11-29", "Descanso por caer la Independencia en domingo"),
  f("2027-12-08", "Día de la Madre"),
  f("2027-12-20", "Día de Duelo Nacional"),
  f("2027-12-25", "Navidad"),
];

const VENEZUELA_2027: Festivo[] = [
  f("2027-01-01", "Año Nuevo"),
  f("2027-01-11", "Día de Reyes", "bancario", "Trasladado desde el 6 de enero."),
  f("2027-01-18", "Día de la Divina Pastora", "bancario", "Trasladado desde el 14 de enero."),
  f("2027-02-08", "Lunes de Carnaval"),
  f("2027-02-09", "Martes de Carnaval"),
  f("2027-03-19", "Día de San José", "bancario"),
  f("2027-03-25", "Jueves Santo"),
  f("2027-03-26", "Viernes Santo"),
  f("2027-04-19", "Declaración de la Independencia"),
  f("2027-05-01", "Día del Trabajo"),
  f("2027-05-10", "Ascensión del Señor", "bancario", "Trasladado desde el 6 de mayo."),
  f("2027-05-31", "Corpus Christi", "bancario", "Trasladado desde el 27 de mayo."),
  f("2027-06-24", "Batalla de Carabobo"),
  f("2027-06-28", "San Pedro y San Pablo", "bancario", "Adelantado desde el 29 de junio."),
  f("2027-07-05", "Día de la Independencia"),
  f("2027-07-24", "Natalicio del Libertador"),
  f("2027-10-12", "Día de la Resistencia Indígena"),
  f("2027-10-25", "Día de José Gregorio Hernández", "bancario", "Adelantado desde el 26 de octubre."),
  f("2027-11-01", "Día de Todos los Santos", "bancario"),
  f("2027-11-22", "Virgen de Chiquinquirá", "bancario", "Trasladado desde el 18 de noviembre."),
  f("2027-12-13", "Inmaculada Concepción", "bancario", "Trasladado desde el 8 de diciembre."),
  f("2027-12-24", "Nochebuena"),
  f("2027-12-25", "Navidad"),
  f("2027-12-31", "Fin de Año"),
];

const CHILE_2027: Festivo[] = [
  f("2027-01-01", "Año Nuevo", "feriado", "Irrenunciable."),
  f("2027-03-26", "Viernes Santo"),
  f("2027-03-27", "Sábado Santo"),
  f("2027-05-01", "Día del Trabajo", "feriado", "Irrenunciable."),
  f("2027-05-21", "Día de las Glorias Navales"),
  f("2027-06-21", "Día Nacional de los Pueblos Indígenas"),
  f("2027-06-28", "San Pedro y San Pablo"),
  f("2027-07-16", "Virgen del Carmen"),
  f("2027-08-15", "Asunción de la Virgen"),
  f("2027-09-17", "Feriado adicional de Fiestas Patrias", "feriado", "Por la ley 20.983: el 18 y el 19 caen en fin de semana."),
  f("2027-09-18", "Independencia Nacional", "feriado", "Irrenunciable."),
  f("2027-09-19", "Día de las Glorias del Ejército", "feriado", "Irrenunciable."),
  f("2027-10-11", "Encuentro de Dos Mundos"),
  f("2027-10-31", "Día de las Iglesias Evangélicas y Protestantes"),
  f("2027-11-01", "Día de Todos los Santos"),
  f("2027-12-08", "Inmaculada Concepción"),
  f("2027-12-25", "Navidad", "feriado", "Irrenunciable."),
];

const COSTA_RICA_2027: Festivo[] = [
  f("2027-01-01", "Año Nuevo"),
  f("2027-03-25", "Jueves Santo"),
  f("2027-03-26", "Viernes Santo"),
  f("2027-04-11", "Día de Juan Santamaría", "feriado", "Cae en domingo."),
  f("2027-05-01", "Día del Trabajo"),
  f("2027-07-25", "Anexión del Partido de Nicoya"),
  f("2027-08-02", "Día de la Virgen de los Ángeles", "feriado", "Pago no obligatorio."),
  f("2027-08-15", "Día de la Madre"),
  f("2027-08-31", "Día de la Persona Negra y la Cultura Afrocostarricense", "feriado", "Pago no obligatorio."),
  f("2027-09-15", "Día de la Independencia"),
  f("2027-12-01", "Día de la Abolición del Ejército", "feriado", "Pago no obligatorio."),
  f("2027-12-25", "Navidad"),
];

const POR_PAIS_Y_ANIO: Record<string, Festivo[]> = {
  "PA|2027": PANAMA_2027,
  "VE|2027": VENEZUELA_2027,
  "CL|2027": CHILE_2027,
  "CR|2027": COSTA_RICA_2027,
};

/** Los festivos de un país en un año, por fecha; vacío si ese año todavía no está cargado. */
export function festivosDe(pais: CodigoPaisFestivo, anio: number): Festivo[] {
  return [...(POR_PAIS_Y_ANIO[`${pais}|${anio}`] ?? [])].sort((a, b) => a.fecha.localeCompare(b.fecha));
}

export function esPaisFestivo(valor: unknown): valor is CodigoPaisFestivo {
  return valor === "PA" || valor === "VE" || valor === "CL" || valor === "CR";
}

/** Los años que ya tienen festivos cargados (para decir «todavía no está cargado» en vez de mandar un correo vacío). */
export function aniosConFestivos(): number[] {
  return [...new Set(Object.keys(POR_PAIS_Y_ANIO).map((k) => Number(k.split("|")[1])))].sort();
}
