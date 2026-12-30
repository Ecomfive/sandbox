// Dos anuncios que le funcionaron al equipo y que Hernán pasó para que el Generador aprenda (30 dic 2026). Van en todos los pedidos de ideas, junto a los que el equipo enseña y a los que vendieron en Anuncios Meta.
// Solo se guarda cómo cuentan la historia: sin su marca, sin sus precios y sin lo que prometían de salud, que aquí no se puede decir.

export interface GuionBase {
  nombre: string;
  descripcion: string;
  ficha: string;
}

export const GUIONES_BASE: readonly GuionBase[] = [
  {
    nombre: "Alto: la alternativa que da miedo",
    descripcion: "Frena con lo que nadie quiere hacer, muestra dónde molesta y enseña a usarlo en 3 pasos.",
    ficha: `Ángulo: evitar la alternativa que da miedo o pereza.
Gancho: una orden de alto y una pregunta con esa alternativa («¡Alto! ¿Te quieren [lo que da miedo] por [algo pequeño]? Mira esto antes»). El problema se ve de cerca desde el primer cuadro.
Cómo cuenta la historia, en 29 segundos y 7 planos (uno cada 4 s):
1. Dónde molesta y qué da pena de eso: tres lugares o momentos, con la ropa, con la gente.
2. «Por eso nació este…»: el producto entra a los 9 s, en la mano, con su caja.
3. Cómo actúa, visto por dentro (corte en 3D de la piel).
4. Cómo se usa en tres pasos muy cortos: aplicas, masajeas, dejas.
5. Lo que te ahorras, en lista de «sin…, sin…», y la comodidad que recuperas.
6. Envío gratis y dónde pedirlo, con el producto solo y la cámara acercándose.
En pantalla: subtítulos de 2 a 4 palabras con la palabra clave más grande y en otro color.`,
  },
  {
    nombre: "Un síntoma, un ingrediente",
    descripcion: "Un mismo personaje vive cada molestia y cada una trae su ingrediente; al final todo está en un solo producto.",
    ficha: `Ángulo: todo en uno para un público muy concreto.
Gancho: qué le pasa a un grupo con nombre propio («Qué le pasa a una mujer después de los 40»). Quien es de ese grupo siente que le hablan.
Cómo cuenta la historia, en 39 segundos y planos de unos 4 s:
1. Una lista con ritmo fijo, tres o cuatro veces: una molestia cotidiana contada con un detalle real («hinchada aunque desayunes solo fruta») y el ingrediente que se asocia a ella. La repetición engancha: uno espera la suya.
2. El giro: comprar todo eso por separado sale caro y es un enredo.
3. El producto entra a la mitad (20 s), en la mano del personaje: todo en uno solo.
4. Un uso muy simple, una vez al día.
5. La vida después, en tres frases de dos o tres palabras.
6. Cierre con el producto y cómo pedirlo.
En pantalla: el mismo personaje en todas las escenas, actuando cada molestia de forma exagerada y con humor; una sola paleta de color; una palabra grande a la vez, en el centro.
Los ingredientes solo pueden salir de los datos del producto.`,
  },
];
