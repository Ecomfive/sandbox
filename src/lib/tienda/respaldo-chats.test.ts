import assert from "node:assert/strict";
import test from "node:test";
import { chatDeFila, filaDeRespaldo, leerEstado } from "./respaldo-chats";
import type { ChatPorAtender } from "./por-atender";

const chat = (extra: Partial<ChatPorAtender> = {}): ChatPorAtender => ({
  tiendaId: "t1",
  tienda: "Kenku",
  conversacion: 77,
  nombre: "Ana",
  ultimo: "Gracias",
  minutos: 5,
  desde: "2026-12-28T15:00:00.000Z",
  botApagado: false,
  apagadoPor: null,
  apagadoEn: null,
  noLlego: null,
  comprobado: true,
  cola: "1958",
  cuenta: 3,
  delCliente: true,
  ultimoDe: "cliente",
  iaApagada: true,
  pideHumano: false,
  ...extra,
});

test("la fila de respaldo guarda lo mínimo y recorta lo largo", () => {
  const f = filaDeRespaldo(chat({ nombre: "N".repeat(200), ultimo: "u".repeat(500), cola: "123456789012" }), "2026-12-28T16:00:00.000Z");
  assert.equal(f.nombre.length, 80);
  assert.equal(f.ultimo_texto.length, 200);
  assert.equal(f.cola?.length, 8);
  assert.equal(f.sin_leer, 3);
  assert.equal(f.ia_apagada, true);
  assert.equal(f.ultimo_de, "cliente");
  assert.equal(f.visto_en, "2026-12-28T16:00:00.000Z");
});

test("un número de mensajes sin leer negativo se guarda en cero", () => {
  assert.equal(filaDeRespaldo(chat({ cuenta: -4 }), "x").sin_leer, 0);
});

test("de la fila guardada sale el chat de la lista, con los minutos solo si escribió el cliente", () => {
  const fila = { tienda_id: "t1", conversacion: 77, nombre: "Ana", cola: "1958", ultimo_texto: "Hola", ultimo_en: "2026-12-28T15:00:00.000Z", ultimo_de: "cliente" as const, sin_leer: 2, ia_apagada: false, pide_humano: true };
  const ahora = Date.parse("2026-12-28T15:30:00.000Z");
  const c = chatDeFila(fila, { id: "t1", nombre: "Kenku" }, ahora);
  assert.equal(c.minutos, 30);
  assert.equal(c.cuenta, 2);
  assert.equal(c.pideHumano, true);
  assert.equal(c.delCliente, true);
  assert.equal(chatDeFila({ ...fila, ultimo_de: "ia" }, { id: "t1", nombre: "Kenku" }, ahora).minutos, null);
});

test("el estado del recorrido solo acepta un cursor con la forma esperada", () => {
  assert.deepEqual(leerEstado({ siguiente: "abc.DEF_123=", ultimaVueltaEn: "2026-12-28T10:00:00.000Z", paginas: 12 }), { siguiente: "abc.DEF_123=", ultimaVueltaEn: "2026-12-28T10:00:00.000Z", paginas: 12 });
  assert.equal(leerEstado({ siguiente: "a b; drop table" }).siguiente, null);
  assert.equal(leerEstado({ ultimaVueltaEn: "no es fecha" }).ultimaVueltaEn, null);
  assert.deepEqual(leerEstado(null), { siguiente: null, ultimaVueltaEn: null, paginas: 0 });
});
