import assert from "node:assert/strict";
import test from "node:test";
import { enlaceRuta, guionLlamada, loQueLleva, mensajeNoContesto, ordenarRuta, primerNombre, productoCorto, siguienteALlamar, textoLlamada, type LlamadaPedido } from "./llamadas";

const ll = (o: Partial<LlamadaPedido>): LlamadaPedido => ({ resultado: "espera", franja: null, hora: null, volverA: null, en: "2026-12-03T13:00:00Z", veces: 1, ...o });

test("el nombre del producto para decirlo en voz alta", () => {
  assert.equal(productoCorto("1× Turkesterone - Cápsulas de Ajuga Turkestanica con Tongkat Ali"), "Turkesterone");
  assert.equal(productoCorto("Cojín Organizador para Autos (5 en 1) - Todo en un solo lugar"), "Cojín Organizador para Autos");
  assert.equal(productoCorto("Lemme Burn – Cápsulas para Activar el Metabolismo"), "Lemme Burn");
  assert.equal(productoCorto("Ximonth | Crema de Hierbas para las Hemorroides"), "Ximonth");
  assert.equal(productoCorto("Oralhoe Dental™-Gel reparador de encías, Limpieza de la cavidad bucal"), "Oralhoe Dental-Gel reparador de encías");
  assert.ok(productoCorto("Eye Vitamin™ Vitaminas para ojos apoya salud visual y reduce fatiga ocular").length <= 40);
});

test("lo que lleva y el guion", () => {
  assert.equal(loQueLleva([{ nombre: "Polvo Teeth Restoration |  La solución integral", cantidad: 2 }]), "2 Polvo Teeth Restoration");
  assert.equal(loQueLleva([{ nombre: "Mini Bicicleta Estática", cantidad: 1 }, { nombre: "Almohada de relajación viajera", cantidad: 1 }]), "Mini Bicicleta Estática y Almohada de relajación viajera");
  assert.equal(loQueLleva([]), "su pedido");
  assert.equal(primerNombre("MARÍA JOSÉ PÉREZ"), "María");
  const g = guionLlamada({ cliente: "ana gómez", delivery: "July", tienda: "Kenku", lineas: [{ nombre: "Turkesterone - Cápsulas", cantidad: 1 }], cobrar: 32.9 });
  assert.equal(g, "Hola, Ana. Le habla July, el delivery de Kenku. Hoy le llevo su Turkesterone. Son $32.90 al recibir. ¿A qué hora le queda bien recibirlo?");
  assert.match(guionLlamada({ cliente: null, delivery: "July", tienda: "Kenku", lineas: [], cobrar: 0 }), /^Hola\. .*Ya está pagado\./);
  assert.match(mensajeNoContesto({ cliente: "Ana", delivery: "July", tienda: "Nuvo", lineas: [], cobrar: 10, numero: "45033" }), /#45033/);
});

test("cómo quedó la llamada", () => {
  assert.equal(textoLlamada(null), "Falta llamar");
  assert.equal(textoLlamada(ll({ franja: "tarde" })), "Me espera en la tarde");
  assert.equal(textoLlamada(ll({ franja: "hora", hora: "14:30" })), "Me espera a las 14:30");
  assert.equal(textoLlamada(ll({ resultado: "no_contesto", volverA: "2026-12-03T14:15:00Z" })), "No contestó · 9:15");
  assert.equal(textoLlamada(ll({ resultado: "otro_dia" })), "Pide otro día");
});

test("la ruta en orden: primero los que esperan, por hora y juntando la zona", () => {
  const p = (id: string, corregimiento: string | null, llamada: LlamadaPedido | null) => ({ id, corregimiento, llamada });
  const ruta = ordenarRuta([
    p("a", "Juan Díaz", null),
    p("b", "San Miguelito", ll({ franja: "tarde" })),
    p("c", "Juan Diaz", ll({ franja: "manana" })),
    p("d", "Don Bosco", ll({ resultado: "no_contesto", volverA: "2026-12-03T15:00:00Z" })),
    p("e", "San Miguelito", ll({ franja: "manana" })),
    p("f", "Belisario", ll({ resultado: "otro_dia" })),
    p("g", "Juan Díaz", ll({ franja: "hora", hora: "08:30" })),
    p("h", "Don Bosco", ll({ resultado: "no_contesto", volverA: "2026-12-03T14:00:00Z" })),
  ]);
  assert.deepEqual(
    ruta.map((x) => x.id),
    ["g", "c", "e", "b", "h", "d", "a", "f"],
  );
});

test("a quién llamar ahora", () => {
  const ahora = new Date("2026-12-03T14:30:00Z");
  const sinLlamar = [{ id: "a", llamada: ll({}) }, { id: "b", llamada: null }];
  assert.equal(siguienteALlamar(sinLlamar, ahora)?.id, "b");
  const reintentos = [
    { id: "a", llamada: ll({ resultado: "no_contesto", volverA: "2026-12-03T15:00:00Z" }) },
    { id: "b", llamada: ll({ resultado: "no_contesto", volverA: "2026-12-03T14:00:00Z" }) },
  ];
  assert.equal(siguienteALlamar(reintentos, ahora)?.id, "b");
  assert.equal(siguienteALlamar([reintentos[0]], ahora), null);
});

test("la ruta en Google Maps: en orden y con tope de diez paradas", () => {
  assert.equal(enlaceRuta([{ direccion: null, corregimiento: " " }]), null);
  const r = enlaceRuta([
    { direccion: "Calle 1", corregimiento: "Juan Díaz" },
    { direccion: null, corregimiento: null },
    { direccion: null, corregimiento: "San Miguelito" },
  ])!;
  assert.equal(r.paradas, 2);
  assert.equal(r.quedan, 0);
  assert.ok(r.url.startsWith("https://www.google.com/maps/dir/?api=1"));
  assert.ok(r.url.includes(`destination=${encodeURIComponent("San Miguelito, Panamá")}`));
  assert.ok(r.url.includes(`waypoints=${encodeURIComponent("Calle 1, Juan Díaz, Panamá")}`));
  const muchas = enlaceRuta(Array.from({ length: 13 }, (_, i) => ({ direccion: `Casa ${i}`, corregimiento: null })))!;
  assert.equal(muchas.paradas, 10);
  assert.equal(muchas.quedan, 3);
});
