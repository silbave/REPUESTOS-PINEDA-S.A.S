import React, { useCallback, useEffect, useState } from "react";
import { supabase } from "../supabase";
import { ACCEPT, eliminarSoporte, subirSoportes, urlsFirmadas } from "../lib/storage";
import { errorMsg, fechaHora } from "../lib/format";
import { Alert } from "./ui";

/**
 * Galería de soportes (fotos/PDF) de un documento, un pago o la empresa.
 * Props: empresaId, documentoId?, pagoId?, isAdmin, onChange?
 */
export default function Soportes({ empresaId, documentoId, pagoId, soloGenerales, isAdmin, onChange }) {
  const [items, setItems] = useState([]);
  const [urls, setUrls] = useState({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [visor, setVisor] = useState(null);

  const cargar = useCallback(async () => {
    setLoading(true); setError("");
    let q = supabase.from("archivos_soporte").select("*").eq("empresa_id", empresaId).order("created_at");
    if (documentoId) q = q.eq("documento_id", documentoId);
    else if (pagoId) q = q.eq("pago_id", pagoId);
    else if (soloGenerales) q = q.is("documento_id", null).is("pago_id", null);
    const { data, error } = await q;
    if (error) { setError(errorMsg(error)); setLoading(false); return; }
    setItems(data || []);
    try { setUrls(await urlsFirmadas((data || []).map(d => d.ruta_storage))); }
    catch (e) { setError("No fue posible generar los enlaces de las imágenes: " + errorMsg(e)); }
    setLoading(false);
  }, [empresaId, documentoId, pagoId, soloGenerales]);

  useEffect(() => { cargar(); }, [cargar]);

  async function subir(e) {
    const files = e.target.files;
    if (!files?.length) return;
    setLoading(true); setError("");
    const r = await subirSoportes(files, { empresa_id: empresaId, documento_id: documentoId, pago_id: pagoId });
    e.target.value = "";
    if (r.errores.length) setError(r.errores.join(" | "));
    await cargar();
    onChange?.();
  }

  async function borrar(item) {
    if (!window.confirm(`¿Eliminar el soporte "${item.nombre_original}"? Esta acción queda registrada en la auditoría.`)) return;
    try { await eliminarSoporte(item); await cargar(); onChange?.(); }
    catch (e) { setError(errorMsg(e)); }
  }

  const esImagen = it => (it.tipo_mime || "").startsWith("image/") && !/hei[cf]/.test(it.tipo_mime || "");

  return (
    <div className="soportes">
      <div className="list-toolbar">
        <div><h3>Soportes ({items.length})</h3><p className="muted">Fotos o PDF originales. Son la fuente primaria del registro.</p></div>
        {isAdmin && <label className="secondary file-button">＋ Agregar fotos / PDF
          <input type="file" accept={ACCEPT} multiple onChange={subir} hidden />
        </label>}
      </div>
      <Alert>{error}</Alert>
      {loading && <p className="muted">Cargando soportes...</p>}
      {!loading && items.length === 0 && <p className="muted">Sin soportes adjuntos.</p>}
      <div className="thumbs">
        {items.map(it => (
          <figure key={it.id} className="thumb">
            {esImagen(it) && urls[it.ruta_storage]
              ? <img src={urls[it.ruta_storage]} alt={it.nombre_original} onClick={() => setVisor(it)} />
              : <a className="file-tile" href={urls[it.ruta_storage]} target="_blank" rel="noreferrer">{(it.tipo_mime || "").includes("pdf") ? "PDF" : "Archivo"}</a>}
            <figcaption>
              <span title={it.nombre_original}>{it.nombre_original}</span>
              <small className="muted">{fechaHora(it.created_at)}</small>
              <span className="thumb-actions">
                {urls[it.ruta_storage] && <a href={urls[it.ruta_storage]} target="_blank" rel="noreferrer">Abrir</a>}
                {isAdmin && <button className="link-button danger-text" onClick={() => borrar(it)}>Eliminar</button>}
              </span>
            </figcaption>
          </figure>
        ))}
      </div>
      {visor && (
        <div className="lightbox" onClick={() => setVisor(null)}>
          <img src={urls[visor.ruta_storage]} alt={visor.nombre_original} />
          <p>{visor.nombre_original} — clic para cerrar. Usa “Abrir” para ampliar con zoom.</p>
        </div>
      )}
    </div>
  );
}
