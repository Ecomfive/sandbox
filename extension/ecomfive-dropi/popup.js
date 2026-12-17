// La ventanita de la extensión: cómo está la sesión de Dropi Panamá y los accesos al panel del sistema y a Dropi.
const PANEL = "https://mom-beta-proveduria.vercel.app/publicaciones-dropi/actualizar";
const pedir = (msg) => chrome.runtime.sendMessage(msg);
const hora = (iso) => new Date(iso).toLocaleString("es-PA", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

document.getElementById("version").textContent = `Versión ${chrome.runtime.getManifest().version}`;
document.getElementById("panel").addEventListener("click", () => chrome.tabs.create({ url: PANEL }));
document.getElementById("abrir-pa").addEventListener("click", () => pedir({ tipo: "mostrar", pais: "pa" }).then(() => window.close()));

// La actualización automática (0.10.0): si está corriendo o cuándo vuelve a revisar.
chrome.storage.local.get(["autoTab", "autoProxima", "autoRevision", "autoMotivo"]).then((g) => {
  const el = document.getElementById("auto");
  if (g.autoTab) el.textContent = "Actualizando Dropi Panamá sola ahora (pestaña de fondo).";
  else if (g.autoProxima && g.autoProxima > Date.now()) el.textContent = `Actualización automática: la próxima, ${hora(new Date(g.autoProxima).toISOString())} (si Dropi Panamá está abierto con la sesión).`;
  // La última revisión (cada 15 minutos) y qué pasó, para saber por qué no corrió.
  if (g.autoRevision) el.textContent += ` Última revisión ${hora(new Date(g.autoRevision).toISOString())}: ${g.autoMotivo || "—"}`;
});

pedir({ tipo: "sesion", pais: "pa", abrir: false }).then((s) => {
  const detalle = document.getElementById("detalle-pa");
  const estado = document.getElementById("estado-pa");
  if (!s || s.error) {
    detalle.textContent = (s && s.error) || "No se pudo revisar.";
    return;
  }
  if (!s.pestana) {
    detalle.textContent = "Dropi Panamá no está abierto.";
    return;
  }
  const valida = s.hay && s.tipoUsuario === "SUPPLIER" && s.tienda === "ECOMFIVE" && (!s.vence || new Date(s.vence) > new Date());
  estado.textContent = valida ? "Activa" : s.hay ? "Otra cuenta o vencida" : "Sin sesión";
  estado.className = valida ? "ok" : "mal";
  detalle.textContent = valida && s.vence ? `ECOMFIVE · vence ${hora(s.vence)}` : "Inicia sesión con la cuenta de ECOMFIVE.";
});
