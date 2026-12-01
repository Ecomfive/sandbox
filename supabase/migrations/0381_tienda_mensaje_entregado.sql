-- El WhatsApp «Entregado a destino» lo manda el sistema cuando el pedido queda pagado (1 dic 2026, pedido de Jhokser), no iComfly al marcarse entregado.
-- Por tienda y apagado de entrada: se enciende en Tiendas Shopify después de desactivar ese flujo en iComfly (si no, el cliente lo recibe dos veces).
-- La fecha dice desde cuándo: solo pedidos marcados entregados después de encenderlo.
alter table tiendas add column if not exists mensaje_entregado_desde timestamptz;
