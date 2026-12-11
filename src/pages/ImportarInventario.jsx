import React, { useState } from "react";
import readExcelFile from "read-excel-file/browser";
import { supabase } from "../supabase";
import { analizarFilas, detectarEncabezado } from "../lib/importador";
import { Alert, Stat } from "../components/ui";
import { errorMsg, hoy, money, num } from "../lib/format";
import { descargarCSV } from "../lib/csv";

export default function ImportarInventario() {
  const [hojas, setHojas] = useState([]);
  const [hoja, setHoja] = useState("");
  const [fechaExist, setFechaExist] = useState(hoy());
  const [resultado, setResultado] = useState(null);
  const [actualizarExistentes, setActualizarExistentes] = useState(false);
  const [confirmo, setConfirmo] = useState(false);
  const [error, setError] = useState("");
  const [mensaje, setMensaje] = useState("");
  const [trabajando, setTrabajando] = useState(false);
  const [progreso, setProgreso] = useState("");

  async function leerArchivo(e) {
    const file = e.target.files?.[0];
    setError(""); setMensaje(""); setResultado(null); setConfirmo(false);
    if (!file) return;
    try {
      const sheets = await readExcelFile(file);
      const utiles = sheets.filter(s => detectarEncabezado(s.data) >= 0);
      if (!utiles.length) { setError("Ninguna hoja tiene la columna 'Codigo Producto'. Verifica que sea la exportación de inventario de World Office."); return; }
      setHojas(utiles);
      // Preferir la hoja de revisión si existe
      setHoja((utiles.find(s => s.sheet === "Catalogo_revision") || utiles[0]).sheet);
    } catch (err) {
      setError("No fue posible leer el archivo. Debe ser .xlsx (no .xls antiguo). Detalle: " + errorMsg(err));
    }
  }

  async function analizar() {
    setError(""); setMensaje(""); setResultado(null); setConfirmo(false); setTrabajando(true);
    try {
      const s = hojas.find(x => x.sheet === hoja);
      const h = detectarEncabezado(s.data);
      const codigos = new Set();
      for (let desde = 0; ; desde += 1000) {
        const { data, error } = await supabase.from("productos").select("codigo").range(desde, desde + 999);
        if (error) throw error;
        data.forEach(d => codigos.add(d.codigo));
        if (data.length < 1000) break;
      }
      setResultado(analizarFilas(s.data, h, codigos, fechaExist));
    } catch (err) { setError(errorMsg(err)); }
    setTrabajando(false);
  }

  async function importar() {
    if (!resultado || !confirmo) return;
    setTrabajando(true); setError(""); setMensaje("");
    let insertados = 0, actualizados = 0;
    const fallos = [];
    try {
      const lotes = [];
      for (let i = 0; i < resultado.nuevos.length; i += 200) lotes.push(resultado.nuevos.slice(i, i + 200));
      for (const [i, lote] of lotes.entries()) {
        setProgreso(`Insertando lote ${i + 1} de ${lotes.length}...`);
        const { error } = await supabase.from("productos").insert(lote.map(f => f.payload));
        if (error) {
          // Si falla el lote, se intenta fila por fila para identificar el problema.
          for (const f of lote) {
            const r = await supabase.from("productos").insert(f.payload);
            if (r.error) fallos.push({ ...f, errores: [errorMsg(r.error)] }); else insertados++;
          }
        } else insertados += lote.length;
      }
      if (actualizarExistentes) {
        for (const [i, f] of resultado.existentes.entries()) {
          if (i % 25 === 0) setProgreso(`Actualizando existentes ${i + 1} de ${resultado.existentes.length}...`);
          // Solo se actualizan precio de referencia y existencias; no se tocan descripciones ya revisadas.
          const { error } = await supabase.from("productos").update({
            precio_venta_referencia: f.payload.precio_venta_referencia,
            existencias_referencia: f.payload.existencias_referencia,
            fecha_existencias: f.payload.fecha_existencias
          }).eq("codigo", f.codigo);
          if (error) fallos.push({ ...f, errores: [errorMsg(error)] }); else actualizados++;
        }
      }
    } catch (err) { setError(errorMsg(err)); }
    setProgreso("");
    setTrabajando(false);
    setMensaje(`Importación terminada: ${insertados} producto(s) nuevos, ${actualizados} actualizado(s), ${fallos.length} con error.`);
    if (fallos.length) setResultado(r => ({ ...r, rechazados: [...r.rechazados, ...fallos], nuevos: [], existentes: [] }));
    else setResultado(r => ({ ...r, nuevos: [], existentes: [] }));
    setConfirmo(false);
  }

  function exportarRechazados() {
    descargarCSV("importacion_rechazados.csv", [
      { label: "Fila Excel", key: "filaExcel" }, { label: "Código", key: "codigo" },
      { label: "Motivo", value: f => f.errores.join("; ") },
      { label: "Descripción", value: f => f.payload.descripcion_original }
    ], resultado.rechazados);
  }

  return (
    <>
      <div className="page-heading">
        <div><p className="eyebrow">CATÁLOGO / IMPORTACIÓN</p><h1>Importar inventario desde Excel</h1>
          <p className="muted">Vista previa, validación y detección de duplicados antes de guardar. No se inventan datos.</p></div>
        <a className="secondary button-link" href="#/catalogo">← Volver al catálogo</a>
      </div>
      <Alert>{error}</Alert>
      <Alert type="success">{mensaje}</Alert>

      <section className="panel">
        <h2>1. Selecciona el archivo</h2>
        <p className="muted">Usa el archivo <code>Inventario_base_Repuestos_Pineda_revision.xlsx</code> (hoja <b>Catalogo_revision</b>) o una exportación nueva de World Office en formato .xlsx.</p>
        <div className="form-grid">
          <label>Archivo Excel (.xlsx)<input type="file" accept=".xlsx" onChange={leerArchivo} /></label>
          {hojas.length > 0 && <label>Hoja a importar<select value={hoja} onChange={e => { setHoja(e.target.value); setResultado(null); }}>
            {hojas.map(s => <option key={s.sheet} value={s.sheet}>{s.sheet} ({s.data.length} filas)</option>)}
          </select></label>}
          {hojas.length > 0 && <label>Fecha a la que corresponden las existencias<input type="date" value={fechaExist} onChange={e => setFechaExist(e.target.value)} /></label>}
        </div>
        {hojas.length > 0 && <div className="form-actions"><button className="primary" onClick={analizar} disabled={trabajando}>{trabajando ? "Analizando..." : "2. Analizar (vista previa)"}</button></div>}
      </section>

      {resultado && <>
        <section className="stats-grid four">
          <Stat label="Nuevos para crear" value={resultado.nuevos.length} />
          <Stat label="Ya existen en el sistema" value={resultado.existentes.length} hint="No se crean de nuevo" />
          <Stat label="Rechazados (revisar)" value={resultado.rechazados.length} tone={resultado.rechazados.length ? "danger" : ""} />
          <Stat label="Con avisos (quedan pendientes)" value={resultado.conAvisos} tone="warn" hint={`${resultado.vacias} filas vacías ignoradas`} />
        </section>

        {resultado.rechazados.length > 0 && <section className="panel">
          <div className="list-toolbar"><div><h2>Filas rechazadas</h2><p className="muted">No se importan. Corrígelas en el Excel o créalas a mano después de revisar.</p></div>
            <button className="secondary" onClick={exportarRechazados}>Descargar CSV</button></div>
          <div className="table-wrap"><table><thead><tr><th>Fila</th><th>Código</th><th>Motivo</th></tr></thead><tbody>
            {resultado.rechazados.map((f, i) => <tr key={i}><td>{f.filaExcel}</td><td className="code">{f.codigo}</td><td>{f.errores.join("; ")}</td></tr>)}
          </tbody></table></div>
        </section>}

        {resultado.nuevos.length > 0 && <section className="panel">
          <h2>Vista previa de nuevos (primeros 50)</h2>
          <div className="table-wrap"><table><thead><tr><th>Fila</th><th>Código</th><th>Descripción original</th><th>Unidad</th><th className="num">Precio ref.</th><th className="num">IVA %</th><th className="num">Existencias</th><th>Avisos</th></tr></thead><tbody>
            {resultado.nuevos.slice(0, 50).map(f => <tr key={f.filaExcel}>
              <td>{f.filaExcel}</td><td className="code">{f.codigo}</td>
              <td>{f.payload.descripcion_original || <span className="muted">— vacía —</span>}</td>
              <td>{f.payload.unidad_medida}</td><td className="num">{money(f.payload.precio_venta_referencia)}</td>
              <td className="num">{num(f.payload.iva_porcentaje)}</td><td className="num">{num(f.payload.existencias_referencia)}</td>
              <td>{f.avisos.length ? <span className="badge warn" title={f.avisos.join("; ")}>{f.avisos.length} aviso(s)</span> : "—"}</td>
            </tr>)}
          </tbody></table></div>
        </section>}

        {(resultado.nuevos.length > 0 || resultado.existentes.length > 0) && <section className="panel">
          <h2>3. Confirmar importación</h2>
          <ul className="muted list">
            <li>Todos los productos importados quedan con estado <b>“Pendiente de revisión”</b>.</li>
            <li>Las descripciones vacías quedan vacías (no se copian ni se inventan).</li>
            <li>Precio1 en cero queda sin precio de referencia. IVA 0,19 se guarda como 19 %.</li>
            <li>Las existencias se guardan como dato de referencia de World Office a la fecha indicada.</li>
          </ul>
          {resultado.existentes.length > 0 && <label className="checkbox-label"><input type="checkbox" checked={actualizarExistentes} onChange={e => setActualizarExistentes(e.target.checked)} />
            Actualizar precio de referencia y existencias de los {resultado.existentes.length} código(s) que ya existen (no cambia descripciones).</label>}
          <label className="checkbox-label"><input type="checkbox" checked={confirmo} onChange={e => setConfirmo(e.target.checked)} />
            Revisé la vista previa y autorizo la importación.</label>
          <div className="form-actions">
            {progreso && <span className="muted">{progreso}</span>}
            <button className="primary" onClick={importar} disabled={!confirmo || trabajando}>{trabajando ? "Importando..." : "Importar ahora"}</button>
          </div>
        </section>}
      </>}
    </>
  );
}
