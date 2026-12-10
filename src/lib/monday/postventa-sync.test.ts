import assert from "node:assert/strict";
import test from "node:test";
import type { ItemPostventa } from "./postventa";
import { archivosNuevos, fusion, huella, nombreArchivo, valoresDeFila, valoresDeItem, type Valores } from "./postventa-sync";

const ctx = { mondayDespues: false, delSistema: true };
const item = (m: Partial<ItemPostventa> = {}): ItemPostventa => ({
  id: "1",
  name: "Kenku: realizar reembolso al pedido #44510",
  created_at: "2026-12-10T10:00:00Z",
  updated_at: "2026-12-10T10:00:00Z",
  grupo: "Cambios/Retiros/Reembolsos/Complementos",
  estado: "En Proceso",
  valorReembolso: "34.5",
  valorEnvio: "",
  comentarios: [],
  otras: { fecha: "2026-12-12", responsable: "Yanixia Pérez", notificar: "" },
  ...m,
});
const fila = {
  nombre: "Kenku: realizar reembolso al pedido #44510",
  grupo: "Cambios/Retiros/Reembolsos/Complementos",
  estado: "En Proceso",
  reembolso: "34.50",
  valor_envio: null,
  fecha: "2026-12-12",
  seguimiento: null,
  notificar: null,
  fecha_notificacion: null,
};

test("una solicitud igual en los dos lados no cambia nada", () => {
  const sistema = valoresDeFila(fila, { responsable: "Yanixia Perez", cuenta: null });
  assert.deepEqual(fusion(sistema, valoresDeItem(item()), valoresDeItem(item()), ctx), { aplicar: [], enviar: [] });
  assert.deepEqual(fusion(sistema, null, valoresDeItem(item()), ctx), { aplicar: [], enviar: [] });
});

test("lo cambiado en Monday entra; lo cambiado solo en el sistema se queda", () => {
  const base = valoresDeItem(item());
  const sistema: Valores = { ...base, fecha: "2026-12-20" };
  const monday = valoresDeItem(item({ estado: "Hecho", valorReembolso: "" }));
  assert.deepEqual(fusion(sistema, base, monday, ctx), { aplicar: ["estado", "reembolso"], enviar: [] });
});

test("sin recuerdo previo: gana Monday solo si cambió después; si no, se manda lo del sistema", () => {
  const sistema = valoresDeFila({ ...fila, estado: "Asignado" }, { responsable: "Yanixia Pérez", cuenta: null });
  const monday = valoresDeItem(item());
  assert.deepEqual(fusion(sistema, undefined, monday, ctx), { aplicar: [], enviar: ["estado"] });
  assert.deepEqual(fusion(sistema, undefined, monday, { ...ctx, mondayDespues: true }), { aplicar: ["estado"], enviar: [] });
});

test("un reembolso leído del comentario no se escribe en Monday en una venida de allá", () => {
  const sistema: Valores = { reembolso: 24.9 };
  assert.deepEqual(fusion(sistema, null, { reembolso: null }, { mondayDespues: false, delSistema: false }), { aplicar: [], enviar: [] });
});

test("la cuenta del reembolso se compara por su huella", () => {
  assert.equal(huella(" Banco General  123 "), huella("Banco General 123"));
  assert.equal(huella(""), null);
  assert.equal(valoresDeItem(item({ otras: { cuenta: "Banco General 123" } })).cuenta, huella("Banco General 123"));
});

test("un archivo que subió el sistema no vuelve como nuevo", () => {
  const ruta = "storage:S1/0b9c2f10-aaaa-bbbb-cccc-1234567890ab.jpg";
  const deEl = `https://x.monday.com/protected_static/1/resources/2/${nombreArchivo(ruta, ruta)}`;
  const otro = "https://x.monday.com/protected_static/1/resources/3/pago.pdf";
  assert.equal(nombreArchivo(ruta, ruta), "comprobante-0b9c2f10-aaaa-bbbb-cccc-1234567890ab.jpg");
  assert.deepEqual(archivosNuevos([deEl, otro], [ruta]), [otro]);
  assert.deepEqual(archivosNuevos([otro], [ruta, otro]), []);
});
