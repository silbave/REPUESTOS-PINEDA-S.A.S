import React, { useState } from "react";
import { supabase } from "../supabase";
import { TIPOS_ID } from "../lib/constants";
import { errorMsg } from "../lib/format";
import { Alert, Modal } from "./ui";

const vacio = {
  nombre: "", tipo_identificacion: "NIT", identificacion: "", contacto: "", telefono: "",
  correo: "", direccion: "", ciudad: "", plazo_pago_dias: "", notas: "",
  datos_por_confirmar: false, activo: true
};

export default function EmpresaForm({ empresa, onClose, onSaved }) {
  const [form, setForm] = useState(() => {
    if (!empresa) return vacio;
    const f = {};
    for (const k of Object.keys(vacio)) f[k] = empresa[k] ?? vacio[k];
    return f;
  });
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const upd = e => {
    const { name, value, type, checked } = e.target;
    setForm(f => ({ ...f, [name]: type === "checkbox" ? checked : value }));
  };

  async function guardar(e) {
    e.preventDefault(); setError("");
    const nombre = form.nombre.trim();
    if (!nombre) { setError("El nombre o razón social es obligatorio."); return; }
    const plazo = form.plazo_pago_dias === "" ? null : Number(form.plazo_pago_dias);
    if (plazo !== null && (!Number.isInteger(plazo) || plazo < 0)) { setError("El plazo de pago debe ser un número entero de días."); return; }
    if (form.correo && !/^\S+@\S+\.\S+$/.test(form.correo.trim())) { setError("El correo no parece válido."); return; }
    const payload = {
      nombre,
      tipo_identificacion: form.tipo_identificacion,
      identificacion: form.identificacion.trim() || null,
      contacto: form.contacto.trim() || null,
      telefono: form.telefono.trim() || null,
      correo: form.correo.trim() || null,
      direccion: form.direccion.trim() || null,
      ciudad: form.ciudad.trim() || null,
      plazo_pago_dias: plazo,
      notas: form.notas.trim() || null,
      datos_por_confirmar: Boolean(form.datos_por_confirmar),
      activo: Boolean(form.activo)
    };
    setSaving(true);
    const r = empresa
      ? await supabase.from("empresas").update(payload).eq("id", empresa.id).select().single()
      : await supabase.from("empresas").insert(payload).select().single();
    setSaving(false);
    if (r.error) { setError(errorMsg(r.error)); return; }
    onSaved?.(r.data);
  }

  return (
    <Modal title={empresa ? "Editar empresa" : "Nueva empresa / cliente"} subtitle="Empresa a la que Repuestos Pineda le vende o le presta servicios." onClose={onClose}>
      <form onSubmit={guardar}>
        <div className="form-grid">
          <label className="span-2">Nombre o razón social *<input name="nombre" value={form.nombre} onChange={upd} maxLength="200" required autoFocus /></label>
          <label>Tipo de identificación<select name="tipo_identificacion" value={form.tipo_identificacion} onChange={upd}>
            {TIPOS_ID.map(t => <option key={t} value={t}>{t === "POR_CONFIRMAR" ? "Por confirmar" : t}</option>)}
          </select></label>
          <label>NIT / identificación<input name="identificacion" value={form.identificacion} onChange={upd} maxLength="30" placeholder="Ej. 900.123.456-7" /></label>
          <label>Persona de contacto<input name="contacto" value={form.contacto} onChange={upd} maxLength="150" /></label>
          <label>Teléfono<input name="telefono" value={form.telefono} onChange={upd} maxLength="60" /></label>
          <label>Correo<input name="correo" type="email" value={form.correo} onChange={upd} maxLength="150" /></label>
          <label>Ciudad<input name="ciudad" value={form.ciudad} onChange={upd} maxLength="100" /></label>
          <label className="span-2">Dirección<input name="direccion" value={form.direccion} onChange={upd} maxLength="250" /></label>
          <label>Plazo de pago (días)<input name="plazo_pago_dias" type="number" min="0" step="1" value={form.plazo_pago_dias} onChange={upd} placeholder="Ej. 30" /></label>
          <div />
          <label className="span-2">Notas<textarea name="notas" rows="3" value={form.notas} onChange={upd} /></label>
          <label className="checkbox-label"><input type="checkbox" name="datos_por_confirmar" checked={form.datos_por_confirmar} onChange={upd} /> Datos por confirmar (nombre/NIT no verificados)</label>
          <label className="checkbox-label"><input type="checkbox" name="activo" checked={form.activo} onChange={upd} /> Empresa activa</label>
        </div>
        <Alert>{error}</Alert>
        <div className="form-actions">
          <button type="button" className="secondary" onClick={onClose}>Cancelar</button>
          <button className="primary" disabled={saving}>{saving ? "Guardando..." : "Guardar empresa"}</button>
        </div>
      </form>
    </Modal>
  );
}
