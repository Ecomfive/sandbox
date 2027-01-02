// Las extensiones de Chrome que usa el equipo (2 ene 2027, pedido de Jhokser: las asesoras no sabían que eran dos ni dónde descargar cada una). Lo puro, con prueba: qué hace cada
// una, quién la necesita y cómo se instala. La pantalla es `ExtensionesDelEquipo` y va en Pedidos de tienda, Confirmación y Logística. Una extensión nueva se agrega aquí.

import { PASOS_INSTALAR_EXTENSION, RUTA_ZIP_EXTENSION, VERSION_EXTENSION_DESCARGA } from "@/lib/dropi-actualizar/descarga-extension";
import { VERSION_EXTENSION_USO } from "@/lib/rendimiento/uso-externo";

export interface ExtensionDelEquipo {
  id: "uso" | "dropi";
  nombre: string;
  version: string;
  /** El .zip, dentro de `public/`. */
  ruta: string;
  /** La carpeta que queda al extraerlo: la que se elige en «Cargar descomprimida». */
  carpeta: string;
  /** Las asesoras tienen que tenerla: el sistema se lo avisa con una franja roja hasta que la instalan. */
  obligatoria: boolean;
  queHace: string;
  quienes: string;
  pasos: string[];
}

const PASOS_INSTALAR_USO = [
  "Descarga el archivo con el botón «Descargar» y extráelo (clic derecho › «Extraer todo…»): queda una carpeta «ecomfive-uso». Muévela a un lugar donde no la borres, por ejemplo Documentos.",
  "En Chrome abre chrome://extensions (escríbelo en la barra de direcciones) y activa «Modo de desarrollador», arriba a la derecha.",
  "Si ya tenías «Ecomfive · Uso» y el sistema pide actualizarla, quítala primero con su botón «Quitar».",
  "Pulsa «Cargar descomprimida» y elige la carpeta «ecomfive-uso».",
  "Vuelve a abrir el sistema y recárgalo (F5): la franja roja se quita sola en cuanto la extensión avisa su versión.",
];

export const EXTENSIONES_DEL_EQUIPO: ExtensionDelEquipo[] = [
  {
    id: "uso",
    nombre: "Ecomfive · Uso",
    version: VERSION_EXTENSION_USO,
    ruta: "/extensiones/ecomfive-uso.zip",
    carpeta: "ecomfive-uso",
    obligatoria: true,
    queHace: "Mide el tiempo que trabajas en iComfly, en SISCORE (Servientrega) y en el sistema, para que cuente en Rendimiento y en tu Jornada. No lee las páginas ni guarda pedidos ni clientes.",
    quienes: "Todas las asesoras, en el Chrome donde trabajan.",
    pasos: PASOS_INSTALAR_USO,
  },
  {
    id: "dropi",
    nombre: "Ecomfive · Dropi",
    version: VERSION_EXTENSION_DESCARGA,
    ruta: RUTA_ZIP_EXTENSION,
    carpeta: "ecomfive-dropi",
    obligatoria: false,
    queHace: "Lee SISCORE para traer al sistema el estado y la guía de los pedidos de interior («Actualizar este pedido» y «Leer SISCORE»), y trae los datos de Dropi, Drop y Dunamixfy.",
    quienes: "Quien actualiza pedidos de interior, la Logística de Servientrega o los datos de las plataformas.",
    pasos: PASOS_INSTALAR_EXTENSION,
  },
];
