// Lógica del importador de inventario (sin dependencias de React para poder probarla).
// Formato esperado: exportación "Listado de Productos de Inventario" de World Office
// o la hoja "Catalogo_revision" del archivo de revisión.

const norm = s => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "")
  .toLowerCase().replace(/[^a-z0-9]/g, "");

const COLUMNAS = {
  codigo: ["codigoproducto", "codigo"],
  descripcion: ["descripcion"],
  maximo: ["maximopermitido"],
  minimo: ["minimopermitido"],
  reorden: ["puntoreorden"],
  unidad: ["unidaddemedida", "unidad"],
  precio1: ["precio1"],
  iva: ["iva"],
  existencias: ["existencias"],
  marca: ["marcaconfirmada", "marca"],
  referencia: ["referenciafabricante"],
  estadoRevision: ["estadorevision"],
  observaciones: ["observaciones"]
};

/** Busca la fila de encabezados (la que contiene "Codigo Producto") en las primeras 10 filas. */
export function detectarEncabezado(data) {
  for (let i = 0; i < Math.min(10, data.length); i++) {
    const fila = (data[i] || []).map(norm);
    if (fila.includes("codigoproducto")) return i;
  }
  return -1;
}

function mapaColumnas(encabezado) {
  const h = encabezado.map(norm);
  const mapa = {};
  for (const [campo, nombres] of Object.entries(COLUMNAS)) {
    const idx = h.findIndex(x => nombres.includes(x));
    if (idx >= 0) mapa[campo] = idx;
  }
  return mapa;
}

const texto = v => (v === null || v === undefined ? "" : String(v).trim());
function numero(v) {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "number") return v;
  const n = Number(String(v).replace(/\s/g, "").replace(",", "."));
  return Number.isFinite(n) ? n : NaN;
}

function unidad(v) {
  const t = texto(v).toUpperCase().replace(/\.$/, "");
  if (!t) return "UND";
  return t;
}

/**
 * Analiza las filas y devuelve { nuevos, existentes, rechazados, vacias, avisos }.
 * - No inventa datos: lo que falta queda vacío y el producto queda "pendiente".
 * - Códigos duplicados dentro del archivo se rechazan TODOS para revisión manual.
 */
export function analizarFilas(data, filaEncabezado, codigosExistentes, fechaExistencias) {
  const mapa = mapaColumnas(data[filaEncabezado] || []);
  if (mapa.codigo === undefined) throw new Error("No se encontró la columna 'Codigo Producto'.");
  const existentes = new Set([...codigosExistentes].map(c => c.toUpperCase()));
  const filas = [];
  let vacias = 0;

  for (let i = filaEncabezado + 1; i < data.length; i++) {
    const r = data[i] || [];
    const get = campo => (mapa[campo] === undefined ? null : r[mapa[campo]]);
    const codigo = texto(get("codigo"));
    if (!codigo) { vacias++; continue; }
    const avisos = [];
    const errores = [];

    const descripcion = texto(get("descripcion"));
    if (!descripcion) avisos.push("Descripción vacía en el origen");

    let max = numero(get("maximo"));
    const min = numero(get("minimo")), reorden = numero(get("reorden"));
    if (max === 0 && min > 0) {
      // En World Office un máximo 0 suele significar "no definido".
      max = null;
      avisos.push("Máximo 0 en el origen: se dejó vacío");
    }
    const precio = numero(get("precio1"));
    let iva = numero(get("iva"));
    const existencias = numero(get("existencias"));
    if ([max, min, reorden, precio, iva, existencias].some(Number.isNaN)) errores.push("Hay valores numéricos no válidos");
    if (min !== null && max !== null && min > max) errores.push(`Mínimo (${min}) mayor que máximo (${max})`);
    if ([max, min, reorden].some(v => v !== null && v < 0)) errores.push("Niveles de stock negativos");
    if (precio === null || precio === 0) avisos.push("Precio1 en cero o vacío");
    if (iva === null) avisos.push("IVA vacío");
    else if (iva > 0 && iva <= 1) iva = Math.round(iva * 10000) / 100; // 0.19 -> 19
    if (iva !== null && (iva < 0 || iva > 100)) errores.push("IVA fuera de rango");
    if (existencias !== null && existencias < 0) avisos.push("Existencias negativas");

    const estadoOrigen = texto(get("estadoRevision")).toLowerCase();
    const obsOrigen = texto(get("observaciones"));

    filas.push({
      filaExcel: i + 1,
      codigo,
      errores,
      avisos,
      payload: {
        codigo,
        descripcion_original: descripcion || null,
        marca: texto(get("marca")) || null,
        referencia_fabricante: texto(get("referencia")) || null,
        unidad_medida: unidad(get("unidad")),
        stock_maximo: max,
        stock_minimo: min,
        punto_reorden: reorden,
        precio_venta_referencia: precio === 0 ? null : precio,
        iva_porcentaje: iva,
        existencias_referencia: existencias,
        fecha_existencias: existencias === null ? null : fechaExistencias || null,
        estado_revision: estadoOrigen === "revisado" && descripcion && !avisos.length ? "revisado" : "pendiente",
        observaciones: [avisos.length ? `Importación: ${avisos.join("; ")}` : "", obsOrigen].filter(Boolean).join(" | ") || null,
        origen: "importacion_excel",
        activo: true
      }
    });
  }

  // Duplicados dentro del archivo
  const conteo = {};
  for (const f of filas) conteo[f.codigo.toUpperCase()] = (conteo[f.codigo.toUpperCase()] || 0) + 1;
  for (const f of filas) if (conteo[f.codigo.toUpperCase()] > 1) f.errores.push(`Código repetido ${conteo[f.codigo.toUpperCase()]} veces en el archivo`);

  const rechazados = filas.filter(f => f.errores.length);
  const validos = filas.filter(f => !f.errores.length);
  return {
    nuevos: validos.filter(f => !existentes.has(f.codigo.toUpperCase())),
    existentes: validos.filter(f => existentes.has(f.codigo.toUpperCase())),
    rechazados,
    vacias,
    conAvisos: validos.filter(f => f.avisos.length).length
  };
}
