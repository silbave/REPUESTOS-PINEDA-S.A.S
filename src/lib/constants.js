// Catálogos de valores compartidos. Deben coincidir con los CHECK del SQL.

export const TIPOS_DOCUMENTO = [
  { value: "cotizacion", label: "Cotización" },
  { value: "factura", label: "Factura (electrónica / World Office)" },
  { value: "cuenta_cobro", label: "Cuenta de cobro" },
  { value: "remision", label: "Remisión" },
  { value: "recibo", label: "Recibo" },
  { value: "nota_credito", label: "Nota crédito" },
  { value: "otro", label: "Otro" }
];

export const ESTADOS = {
  por_verificar: { label: "Por verificar", cls: "warn" },
  borrador: { label: "Borrador", cls: "neutral" },
  enviada: { label: "Enviada", cls: "info" },
  aceptada: { label: "Aceptada", cls: "info" },
  facturada: { label: "Facturada", cls: "ok" },
  confirmada: { label: "Confirmada", cls: "ok" },
  anulada: { label: "Anulada / descartada", cls: "neutral" }
};

// Estados permitidos por tipo (igual que documentos_estado_tipo_check)
export function estadosPorTipo(tipo) {
  if (tipo === "cotizacion") return ["por_verificar", "borrador", "enviada", "aceptada", "facturada", "anulada"];
  return ["por_verificar", "borrador", "confirmada", "anulada"];
}

export const ESTADOS_PAGO_DOC = {
  no_aplica: { label: "No genera cartera", cls: "neutral" },
  pendiente: { label: "Pendiente de pago", cls: "danger" },
  parcial: { label: "Parcialmente pagada", cls: "warn" },
  pagada: { label: "Pagada", cls: "ok" }
};

export const MEDIOS_PAGO = [
  { value: "transferencia", label: "Transferencia" },
  { value: "consignacion", label: "Consignación" },
  { value: "efectivo", label: "Efectivo" },
  { value: "cheque", label: "Cheque" },
  { value: "tarjeta", label: "Tarjeta" },
  { value: "compensacion", label: "Compensación / cruce" },
  { value: "otro", label: "Otro" }
];

export const ESTADOS_PAGO = {
  por_verificar: { label: "Por verificar", cls: "warn" },
  confirmado: { label: "Confirmado", cls: "ok" },
  anulado: { label: "Anulado", cls: "neutral" }
};

export const TIPOS_ID = ["NIT", "CC", "CE", "PASAPORTE", "OTRO", "POR_CONFIRMAR"];

export const TIPOS_COBRABLES = ["factura", "cuenta_cobro"];

export function tipoLabel(tipo) {
  return TIPOS_DOCUMENTO.find(t => t.value === tipo)?.label.replace(/ \(.*\)$/, "") ?? tipo;
}

export function medioLabel(medio) {
  return MEDIOS_PAGO.find(m => m.value === medio)?.label ?? medio;
}
