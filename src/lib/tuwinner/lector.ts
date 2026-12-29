// El lector de Tu Winner en la extensión «Ecomfive · Dropi» (0.5.0, 2 nov 2026): corre en la pestaña de app.tuwinner.com («tw» en la extensión) y
// sube un solo archivo. Copia exacta de scripts/tuwinner-navegador.js en extension/ecomfive-dropi/lectores/tuwinner.js (la prueba lo exige).

export const LECTOR_TUWINNER = { pais: "tw", archivo: "lectores/tuwinner.js", funcion: "leerTuWinner", estado: "__tuwinner", archivos: ["tuwinner"] } as const;

/** La versión de la extensión que lee la página nueva de Tu Winner (29 dic 2026): las anteriores piden a la API vieja, que contesta «0 ganadores». */
export const VERSION_EXTENSION_TUWINNER = "0.16.2";
/** La que lee también Colombia, Ecuador y Guatemala (14 dic 2026). Con una anterior se leen solo Panamá y México. */
export const VERSION_EXTENSION_TUWINNER_PAISES = "0.9.1";
