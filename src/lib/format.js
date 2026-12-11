// Utilidades de formato para Colombia (pesos y fechas).

const moneyFmt = new Intl.NumberFormat("es-CO", {
  style: "currency", currency: "COP", minimumFractionDigits: 0, maximumFractionDigits: 2
});
const numberFmt = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 3 });

export function money(value) {
  if (value === null || value === undefined || value === "") return "—";
  const n = Number(value);
  return Number.isFinite(n) ? moneyFmt.format(n) : "—";
}

export function num(value) {
  if (value === null || value === undefined || value === "") return "—";
  const n = Number(value);
  return Number.isFinite(n) ? numberFmt.format(n) : "—";
}

// "2026-11-30" -> "30/11/2026" (sin problemas de zona horaria)
export function fecha(value) {
  if (!value) return "—";
  const s = String(value).slice(0, 10);
  const [y, m, d] = s.split("-");
  if (!y || !m || !d) return s;
  return `${d}/${m}/${y}`;
}

export function fechaHora(value) {
  if (!value) return "—";
  return new Date(value).toLocaleString("es-CO", { dateStyle: "short", timeStyle: "short" });
}

export function hoy() {
  const d = new Date();
  const p = n => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function sumarDias(isoDate, dias) {
  if (!isoDate || dias === null || dias === undefined || dias === "") return "";
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + Number(dias)));
  return dt.toISOString().slice(0, 10);
}

/**
 * Convierte lo que escribe el usuario a número.
 * Acepta formato colombiano: "985.600", "$ 985.600", "17.850,50", "985600".
 * Devuelve null si está vacío y NaN si no es válido.
 */
export function parseMoney(input) {
  if (input === null || input === undefined) return null;
  if (typeof input === "number") return input;
  let s = String(input).trim().replace(/\$|\s|COP/gi, "");
  if (s === "") return null;
  const hasDot = s.includes("."), hasComma = s.includes(",");
  if (hasDot && hasComma) {
    // El último separador es el decimal
    if (s.lastIndexOf(",") > s.lastIndexOf(".")) s = s.replace(/\./g, "").replace(",", ".");
    else s = s.replace(/,/g, "");
  } else if (hasDot) {
    const parts = s.split(".");
    // "985.600" o "1.250.000" => miles. "17.5" => decimal.
    if (parts.length > 2 || parts[parts.length - 1].length === 3) s = parts.join("");
  } else if (hasComma) {
    const parts = s.split(",");
    if (parts.length === 2 && parts[1].length <= 2) s = parts.join(".");
    else s = parts.join("");
  }
  if (!/^-?\d+(\.\d+)?$/.test(s)) return NaN;
  return Number(s);
}

export function parseCantidad(input) {
  if (input === null || input === undefined || String(input).trim() === "") return null;
  const s = String(input).trim().replace(",", ".");
  // Permite fracciones como 3/4 (aceite a granel en las cotizaciones)
  const frac = s.match(/^(\d+)\s*\/\s*(\d+)$/);
  if (frac) return Number(frac[1]) / Number(frac[2]);
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}

export function normalizar(text) {
  return String(text ?? "")
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .toLocaleLowerCase("es").trim();
}

export function errorMsg(error) {
  if (!error) return "";
  const m = error.message || String(error);
  if (error.code === "23505") return "Ya existe un registro con ese número o identificación. Revisa que no esté duplicado.";
  if (error.code === "42501" || /row-level security/i.test(m)) return "Tu usuario no tiene permiso para esta operación.";
  if (error.code === "23503") return "No se puede eliminar: hay otros registros asociados (documentos, pagos o soportes).";
  if (/documentos_confirmado_completo/.test(m)) return "Para confirmar un documento debe tener número, fecha y total.";
  if (/documentos_estado_tipo_check/.test(m)) return "Ese estado no es válido para este tipo de documento.";
  if (/documentos_vencimiento_check/.test(m)) return "La fecha de vencimiento no puede ser anterior a la fecha del documento.";
  return m;
}
