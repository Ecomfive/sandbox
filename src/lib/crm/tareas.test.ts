import assert from "node:assert/strict";
import { test } from "node:test";
import { esFechaTarea, grupoDeTarea, llegoLoEsperado, textoAvisoTarea, tituloAvisoLlegada, tareasPorChat, chatsQueTraer } from "./tareas";

test("cada tarea va en su grupo según su estado y su fecha", () => {
  const hoy = "2026-12-23";
  assert.equal(grupoDeTarea({ estado: "pendiente", vence: "2026-12-20" }, hoy), "atrasada");
  assert.equal(grupoDeTarea({ estado: "pendiente", vence: "2026-12-23" }, hoy), "hoy");
  assert.equal(grupoDeTarea({ estado: "pendiente", vence: "2026-12-24" }, hoy), "proxima");
  assert.equal(grupoDeTarea({ estado: "pendiente", vence: null }, hoy), "sin_fecha");
  assert.equal(grupoDeTarea({ estado: "esperando", vence: "2026-12-01" }, hoy), "esperando");
  assert.equal(grupoDeTarea({ estado: "hecha", vence: "2026-12-01" }, hoy), "hecha");
});

test("llega de verdad cuando una compra esperada tiene fecha de llegada o se completa; descartada o ajena, no", () => {
  const compras = [
    { id: "a", fechaLlegada: null, etapa: "tracking" },
    { id: "b", fechaLlegada: "2026-12-22", etapa: "arribo_mercancia" },
    { id: "c", fechaLlegada: null, etapa: "completado" },
    { id: "d", fechaLlegada: null, etapa: "descartado" },
  ];
  assert.equal(llegoLoEsperado(["a"], compras), false);
  assert.equal(llegoLoEsperado(["a", "b"], compras), true);
  assert.equal(llegoLoEsperado(["c"], compras), true);
  assert.equal(llegoLoEsperado(["d"], compras), false);
  assert.equal(llegoLoEsperado(["z"], compras), false, "una compra que no se esperaba no activa la tarea");
  assert.equal(llegoLoEsperado(null, compras), false);
});

test("textos de la tarea y de sus avisos", () => {
  assert.equal(tituloAvisoLlegada("Semilla de calabaza"), "Avisarle que llegó Semilla de calabaza");
  assert.deepEqual(textoAvisoTarea({ titulo: "Avisarle que llegó Semilla de calabaza", cliente: "Jandry" }, "llego"), {
    titulo: "Llegó lo que esperaba · Jandry",
    texto: "Avisarle que llegó Semilla de calabaza",
  });
  assert.equal(textoAvisoTarea({ titulo: "Llamarlo", cliente: null }, "hoy").titulo, "Tarea para hoy");
  assert.equal(esFechaTarea("2026-12-23"), true);
  assert.equal(esFechaTarea("23/12/2026"), false);
  assert.equal(esFechaTarea("2026-13-40"), false);
});

test("las tareas abiertas de cada chat: las suyas y, de las sueltas del dropshipper, las que ve quien mira", () => {
  const t = (o: Partial<import("./tareas").TareaAbierta>) => ({ conversacion_id: null, dropshipper_id: null, titulo: "x", vence: null, estado: "pendiente" as const, responsable_id: null, ...o });
  const tareas = [
    t({ conversacion_id: "c1", titulo: "Mandar ficha", vence: null }),
    t({ conversacion_id: "c1", titulo: "Llamar", vence: "2026-12-01" }),
    t({ conversacion_id: "c1", titulo: "Hecha", estado: "hecha" }),
    t({ dropshipper_id: "d2", titulo: "Seguimiento comercial", responsable_id: "otra" }),
    t({ dropshipper_id: "d2", titulo: "Mía", responsable_id: "yo" }),
  ];
  const chats = [{ id: "c1", dropshipperId: null }, { id: "c2", dropshipperId: "d2" }, { id: "c3", dropshipperId: null }];
  const r = tareasPorChat(tareas, chats, { id: "yo", comercial: false }, "2026-12-03");
  assert.deepEqual(r.get("c1"), { cuantas: 2, titulos: ["Llamar", "Mandar ficha"], urgente: true });
  assert.deepEqual(r.get("c2"), { cuantas: 1, titulos: ["Mía"], urgente: false });
  assert.equal(r.has("c3"), false);
  assert.equal(tareasPorChat(tareas, chats, { id: "yo", comercial: true }, "2026-12-03").get("c2")?.cuantas, 2);
});

test("los chats fuera de los recientes que hay que traer por sus tareas, sin tope", () => {
  const tareas = [{ conversacion_id: "viejo", dropshipper_id: "d1" }, { conversacion_id: "viejo", dropshipper_id: null }, { conversacion_id: "cargado", dropshipper_id: null }, { conversacion_id: null, dropshipper_id: "d2" }];
  assert.deepEqual(chatsQueTraer(tareas, new Set(["cargado"])), { porChat: ["viejo"], porDropshipper: ["d2"] });
  const muchas = Array.from({ length: 250 }, (_, i) => ({ conversacion_id: `c${i}`, dropshipper_id: null }));
  assert.equal(chatsQueTraer(muchas, new Set()).porChat.length, 250);
});
