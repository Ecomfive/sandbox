/**
 * Provincias, cantones y distritos de Costa Rica TAL COMO LOS TIENE DROP (19 dic 2026): copiados del formulario «Editar orden» de app.soydrop.com
 * (7 provincias, 84 cantones, 498 distritos). El cambio de dirección de Costa Rica se elige de aquí para que Drop, iComfly y Shopify reciban el mismo
 * nombre que Drop muestra en sus listas: si Drop cambia un nombre, la extensión avisa que no lo encuentra y hay que poner al día esta lista.
 */
export const GEOGRAFIA_CR: Record<string, Record<string, string[]>> = {
  "San José": {
    "Acosta": ["Cangrejal", "Guaitil", "Palmichal", "Sabanillas", "San Ignacio"],
    "Alajuelita": ["Alajuelita", "Concepción", "San Antonio", "San Felipe", "San Josecito"],
    "Aserrí": ["Aserrí", "La Legua", "Monterrey", "Salitrillos", "San Gabriel", "Tarbaca", "Vuelta de Jorco"],
    "Curridabat": ["Curridabat", "Granadilla", "Sánchez", "Tirrases"],
    "Desamparados": ["Damas", "Desamparados", "Frailes", "Gravilias", "Los Guido", "Patarrá", "Rosario", "San Antonio", "San Cristóbal", "San Juan de Dios", "San Miguel", "San Rafael Abajo", "San Rafael Arriba"],
    "Dota": ["Copey", "Jardín", "Santa María"],
    "Escazú": ["Escazú", "San Antonio", "San Rafael"],
    "Goicoechea": ["Calle Blancos", "Guadalupe", "Ipís", "Mata de Plátano", "Purral", "Rancho Redondo", "San Francisco"],
    "León Cortés Castro": ["Llano Bonito", "San Andrés", "San Antonio", "San Isidro", "San Pablo", "Santa Cruz"],
    "Montes de Oca": ["Mercedes", "Sabanilla", "San Pedro", "San Rafael"],
    "Mora": ["Colón", "Guayabo", "Jaris", "Picagres", "Piedras Negras", "Quitirrisí", "Tabarcia"],
    "Moravia": ["La Trinidad", "San Jerónimo", "San Vicente"],
    "Pérez Zeledón": ["Barú", "Cajón", "Daniel Flores", "El General", "La Amistad", "Páramo", "Pejibaye", "Platanares", "Río Nuevo", "Rivas", "San Isidro de El General", "San Pedro"],
    "Puriscal": ["Barbacoas", "Candelarita", "Chires", "Desamparaditos", "Grifo Alto", "Mercedes Sur", "San Antonio", "San Rafael", "Santiago"],
    "San José": ["Carmen", "Catedral", "Hatillo", "Hospital", "Mata Redonda", "Merced", "Pavas", "San Francisco de Dos Ríos", "San Sebastián", "Uruca", "Zapote"],
    "Santa Ana": ["Brasil", "Piedades", "Pozos", "Salitral", "Santa Ana", "Uruca"],
    "Tarrazú": ["San Carlos", "San Lorenzo", "San Marcos"],
    "Tibás": ["Anselmo Llorente", "Cinco Esquinas", "Colima", "León XIII", "San Juan"],
    "Turrubares": ["Carara", "San Juan de Mata", "San Luis", "San Pablo", "San Pedro"],
    "Vázquez de Coronado": ["Cascajal", "Dulce Nombre de Jesús", "Patalillo", "San Isidro", "San Rafael"],
  },
  "Alajuela": {
    "Alajuela": ["Alajuela", "Carrizal", "Desamparados", "Garita", "Guácima", "Río Segundo", "Sabanilla", "San Antonio", "San Isidro", "San José", "San Rafael", "Sarapiquí", "Tambor", "Turrúcares"],
    "Atenas": ["Atenas", "Concepción", "Escobal", "Jesús", "Mercedes", "San Isidro", "San José", "Santa Eulalia"],
    "Grecia": ["Bolívar", "Grecia", "Puente de Piedra", "Río Cuarto", "San Isidro", "San José", "San Roque", "Tacares"],
    "Guatuso": ["Buenavista", "Cote", "Katira", "San Rafael"],
    "Los Chiles": ["Caño Negro", "El Amparo", "Los Chiles", "San Jorge"],
    "Naranjo": ["Cirrí Sur", "El Rosario", "Naranjo", "Palmitos", "San Jerónimo", "San José", "San Juan", "San Miguel"],
    "Orotina": ["Coyolar", "El Mastate", "Hacienda Vieja", "La Ceiba", "Orotina"],
    "Palmares": ["Buenos Aires", "Candelaria", "Esquipulas", "La Granja", "Palmares", "Santiago", "Zaragoza"],
    "Poás": ["Carrillos", "Sabana Redonda", "San Juan", "San Luis", "San Pedro", "San Rafael"],
    "Río Cuarto": ["Río Cuarto", "Santa Isabel", "Santa Rita"],
    "San Carlos": ["Aguas Zarcas", "Buenavista", "Cutris", "Florencia", "La Fortuna", "Monterrey", "Palmera", "Pital", "Pocosol", "Quesada", "Tigra", "Venado", "Venecia"],
    "San Mateo": ["Desmonte", "Jesús María", "Labrador", "San Mateo"],
    "San Ramón": ["Alfaro", "Ángeles", "Concepción", "Peñas Blancas", "Piedades Norte", "Piedades Sur", "San Isidro", "San Juan", "San Lorenzo", "San Rafael", "San Ramón", "Santiago", "Volio", "Zapotal"],
    "Sarchí": ["Rodríguez", "San Pedro", "Sarchí Norte", "Sarchí Sur", "Toro Amarillo"],
    "Upala": ["Aguas Claras", "Bijagua", "Canalete", "Delicias", "Dos Ríos", "San José o Pizote", "Upala", "Yolillal"],
    "Zarcero": ["Brisas", "Guadalupe", "Laguna", "Palmira", "Tapesco", "Zapote", "Zarcero"],
  },
  "Cartago": {
    "Alvarado": ["Capellades", "Cervantes", "Pacayas"],
    "Cartago": ["Aguacaliente", "Carmen", "Corralillo", "Dulce Nombre", "Guadalupe", "Llano Grande", "Occidental", "Oriental", "Quebradilla", "San Nicolás", "Tierra Blanca"],
    "El Guarco": ["Patio de Agua", "San Isidro", "Tejar", "Tobosi"],
    "Jiménez": ["Juan Viñas", "La Victoria", "Pejibaye", "Tucurrique"],
    "La Unión": ["Concepción", "Dulce Nombre", "Río Azul", "San Diego", "San Juan", "San Rafael", "San Ramón", "Tres Ríos"],
    "Oreamuno": ["Cipreses", "Cote", "Potrero Cerrado", "San Rafael", "Santa Rosa"],
    "Paraíso": ["Birrisito", "Caché", "Llanos de Santa Lucía", "Orosi", "Paraíso", "Santiago"],
    "Turrialba": ["Chirripó", "La Isabel", "La Suiza", "Pavones", "Peralta", "Santa Cruz", "Santa Rosa", "Santa Teresita", "Tayutic", "Tres Equis", "Tuis", "Turrialba"],
  },
  "Heredia": {
    "Barva": ["Barva", "Puente Salas", "San José de la Montaña", "San Pablo", "San Pedro", "San Roque", "Santa Lucía"],
    "Belén": ["Asunción", "Ribera", "San Antonio"],
    "Flores": ["Barrantes", "Llorente", "San Joaquín"],
    "Heredia": ["Heredia", "Mercedes", "San Francisco", "Ulloa", "Varablanca"],
    "San Isidro": ["Concepción", "San Francisco", "San Isidro", "San José"],
    "San Pablo": ["Rincón de Sabanilla", "San Pablo"],
    "San Rafael": ["Ángeles", "Concepción", "San Josecito", "San Rafael", "Santiago"],
    "Santa Bárbara": ["Jesús", "Puraba", "San Juan", "San Pedro", "Santa Bárbara", "Santo Domingo"],
    "Santo Domingo": ["Pará", "Paracito", "San Miguel", "San Vicente", "Santa Rosa", "Santo Domingo", "Santo Tomás", "Tures"],
    "Sarapiquí": ["Cureña", "La Virgen", "Las Horquetas", "Llanuras del Gaspar", "Puerto Viejo"],
  },
  "Guanacaste": {
    "Abangares": ["Colorado", "Juntas", "San Juan", "Sierra"],
    "Bagaces": ["Bagaces", "La Fortuna", "Mogote", "Río Naranjo"],
    "Cañas": ["Bebedero", "Cañas", "Palmira", "Porozal", "San Miguel"],
    "Carrillo": ["Belén", "Filadelfia", "Palmira", "Sardinal"],
    "Hojancha": ["Hojancha", "Huacas", "Matambu", "Monte Romo", "Puerto Carrillo"],
    "La Cruz": ["Garita", "La Cruz", "Santa Cecilia", "Santa Elena"],
    "Liberia": ["Cañas Dulces", "Curubande", "Liberia", "Mayorga", "Nacascolo"],
    "Nandayure": ["Bejuco", "Carmona", "Porvenir", "San Pablo", "Santa Rita", "Zapotal"],
    "Nicoya": ["Belén de Nosarita", "Mansión", "Nicoya", "Nosara", "Quebrada Honda", "Samara", "San Antonio"],
    "Santa Cruz": ["Bolsón", "Cabo Velas", "Cartagena", "Cuajiniquil", "Diriá", "Santa Cruz", "Tamarindo", "Tempate", "Veintisiete de Abril"],
    "Tilarán": ["Arenal", "Cabeceras", "Líbano", "Quebrada Grande", "Santa Rosa", "Tierras Morenas", "Tilarán", "Tronadora"],
  },
  "Puntarenas": {
    "Buenos Aires": ["Biolley", "Boruca", "Brunka", "Buenos Aires", "Changuena", "Colinas", "Pilas", "Potrero Grande", "Volcán"],
    "Corredores": ["Canoas", "Corredor", "La Cuesta", "Laurel"],
    "Coto Brus": ["Aguabuena", "Gutiérrez Braun", "Limoncito", "Pittier", "Sabalito", "San Vito"],
    "Esparza": ["Caldera", "Espíritu Santo", "Macacona", "San Jerónimo", "San Juan Grande", "San Rafael"],
    "Garabito": ["Jacó", "Lagunillas", "Tárcoles"],
    "Golfito": ["Golfito", "Guaycará", "Pavón", "Puerto Jimenez"],
    "Montes de Oro": ["La Unión", "Miramar", "San Isidro"],
    "Monteverde": ["Monteverde"],
    "Osa": ["Bahía Ballena", "Bahía Drake", "Palmar", "Piedras Blancas", "Puerto Cortés", "Sierpe"],
    "Parrita": ["Parrita"],
    "Puerto Jiménez": ["Puerto Jiménez"],
    "Puntarenas": ["Acapulco", "Arancibia", "Barranca", "Chacarita", "Chira", "Chomes", "Cóbano", "El Roble", "Guacimal", "Isla del Coco", "Lepanto", "Manzanillo", "Monte Verde", "Paquera", "Pitahaya", "Puntarenas"],
    "Quepos": ["Naranjito", "Quepos", "Savegre"],
  },
  "Limón": {
    "Guácimo": ["Duacarí", "Guácimo", "Mercedes", "Pocora", "Río Jiménez"],
    "Limón": ["Limón", "Matama", "Río Blanco", "Valle La Estrella"],
    "Matina": ["Batan", "Carrandi", "Matina"],
    "Pococí": ["Cariari", "Colorado", "Guápiles", "Jiménez", "La Colonia", "La Rita", "Roxana"],
    "Siquirres": ["Alegría", "El Cairo", "Florida", "Germania", "Pacuarito", "Reventazón", "Siquirres"],
    "Talamanca": ["Bratsi", "Cahuita", "Sixaola", "Telire"],
  },
};

/** Sin tildes, minúsculas y espacios simples: para comparar lo que escribe una persona o devuelve Drop. */
export function normalizarLugar(s: string | null | undefined): string {
  return (s ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

export function provinciasCR(): string[] {
  return Object.keys(GEOGRAFIA_CR);
}

/** El nombre exacto de la provincia (como lo tiene Drop), o null. */
export function provinciaCR(nombre: string | null | undefined): string | null {
  const n = normalizarLugar(nombre);
  return provinciasCR().find((p) => normalizarLugar(p) === n) ?? null;
}

export function cantonesCR(provincia: string | null | undefined): string[] {
  const p = provinciaCR(provincia);
  return p ? Object.keys(GEOGRAFIA_CR[p]) : [];
}

/** El nombre exacto del cantón dentro de la provincia, o null. */
export function cantonCR(provincia: string | null | undefined, canton: string | null | undefined): string | null {
  const n = normalizarLugar(canton);
  return cantonesCR(provincia).find((c) => normalizarLugar(c) === n) ?? null;
}

export function distritosCR(provincia: string | null | undefined, canton: string | null | undefined): string[] {
  const p = provinciaCR(provincia);
  const c = cantonCR(provincia, canton);
  return p && c ? GEOGRAFIA_CR[p][c] : [];
}

/** El nombre exacto del distrito dentro del cantón, o null. */
export function distritoCR(provincia: string | null | undefined, canton: string | null | undefined, distrito: string | null | undefined): string | null {
  const n = normalizarLugar(distrito);
  return distritosCR(provincia, canton).find((d) => normalizarLugar(d) === n) ?? null;
}

/** La provincia de un cantón cuando el nombre del cantón es único en el país (para proponerla en el formulario si el pedido solo trae el cantón). */
export function provinciaDeCanton(canton: string | null | undefined): string | null {
  const n = normalizarLugar(canton);
  const de = provinciasCR().filter((p) => Object.keys(GEOGRAFIA_CR[p]).some((c) => normalizarLugar(c) === n));
  return de.length === 1 ? de[0] : null;
}
