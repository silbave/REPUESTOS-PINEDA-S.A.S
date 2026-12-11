// Exporta filas a CSV compatible con Excel en español (separador ";" y BOM UTF-8).
export function descargarCSV(nombreArchivo, columnas, filas) {
  const esc = v => {
    if (v === null || v === undefined) return "";
    let s = typeof v === "number" ? String(v).replace(".", ",") : String(v);
    if (/[";\n\r]/.test(s)) s = `"${s.replace(/"/g, '""')}"`;
    return s;
  };
  const lineas = [columnas.map(c => esc(c.label)).join(";")];
  for (const f of filas) lineas.push(columnas.map(c => esc(typeof c.value === "function" ? c.value(f) : f[c.key])).join(";"));
  const blob = new Blob(["﻿" + lineas.join("\r\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = nombreArchivo;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
