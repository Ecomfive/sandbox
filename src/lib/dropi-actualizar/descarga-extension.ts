// La extensión «Ecomfive · Dropi» para descargar desde el sistema (1 dic 2026, pedido de Hernán: las asesoras la necesitan para «Actualizar este pedido» de
// interior y no tienen a quién pedírsela). El .zip está en `public/extensiones/` y lo arma `scripts/generar-zip-extension.mjs`; la prueba
// `descarga-extension.test.ts` exige que tenga lo mismo que `extension/ecomfive-dropi/` y que esta versión sea la del manifiesto.

export const RUTA_ZIP_EXTENSION = "/extensiones/ecomfive-dropi.zip";
/** La versión que trae el .zip (la del manifiesto de la extensión). Al subirla, volver a correr `node scripts/generar-zip-extension.mjs`. */
export const VERSION_EXTENSION_DESCARGA = "0.15.0";

/** Cómo instalarla en Chrome (carga «descomprimida»: Chrome la lee de una carpeta). */
export const PASOS_INSTALAR_EXTENSION: string[] = [
  "Descarga el archivo de la extensión con el botón «Descargar la extensión» (queda en la carpeta Descargas).",
  "Ábrelo: clic derecho sobre ecomfive-dropi.zip › «Extraer todo…» › «Extraer». Se crea una carpeta llamada ecomfive-dropi. Muévela a un lugar donde no la borres (por ejemplo, Documentos): Chrome la lee de ahí cada vez que se abre.",
  "En Chrome, escribe chrome://extensions en la barra de direcciones y pulsa Enter.",
  "Arriba a la derecha, activa «Modo de desarrollador».",
  "Pulsa «Cargar descomprimida», elige la carpeta ecomfive-dropi (la que tiene dentro manifest.json) y «Seleccionar carpeta».",
  "Debe aparecer «Ecomfive · Dropi» con su versión. Si Chrome avisa, al abrirse, que desactive las extensiones del modo de desarrollador, pulsa «Cancelar»: no la desactives.",
  "Vuelve a esta página y recárgala (F5). Listo: solo se hace una vez por Chrome.",
];

/** Para poner al día una extensión que ya estaba instalada (cuando el sistema avisa que es vieja). */
export const PASOS_ACTUALIZAR_EXTENSION: string[] = [
  "Descarga la extensión de nuevo y extráela encima de la carpeta ecomfive-dropi que ya tienes (reemplazar los archivos).",
  "En chrome://extensions, en «Ecomfive · Dropi», pulsa el botón de recargar (la flecha circular).",
  "Recarga esta página (F5).",
];
