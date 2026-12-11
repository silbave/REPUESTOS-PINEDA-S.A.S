import React, { useEffect, useMemo, useState } from "react";
import { supabase } from "../supabase";
import { ESTADOS, TIPOS_COBRABLES, TIPOS_DOCUMENTO, estadosPorTipo } from "../lib/constants";
import { errorMsg, fecha, hoy, money, parseCantidad, parseMoney, sumarDias } from "../lib/format";
import { ACCEPT, subirSoportes } from "../lib/storage";
import { Alert, Modal, MoneyInput } from "./ui";
import { traerTodo } from "../lib/traerTodo";

const lineaVacia = () => ({ cantidad: "", descripcion: "", valor_unitario: "", valor_total: "", producto_codigo: "", por_confirmar: false });
const str = v => (v === null || v === undefined ? "" : String(v));

/**
 * Crear o editar un documento de una empresa (cotización, factura, etc.).
 * Props: documento? (con detalle), empresaId?, tipoInicial?, onClose, onSaved(doc)
 */
export default function DocumentoForm({ documento, empresaId, tipoInicial, onClose, onSaved }) {
  const editando = Boolean(documento);
  const [empresas, setEmpresas] = useState([]);
  const [productos, setProductos] = useState([]);
  const [facturas, setFacturas] = useState([]);
  const [form, setForm] = useState(() => ({
    empresa_id: documento?.empresa_id || empresaId || "",
    tipo: documento?.tipo || tipoInicial || "cotizacion",
    numero: str(documento?.numero),
    fecha: str(documento?.fecha) || (editando ? "" : hoy()),
    fecha_vencimiento: str(documento?.fecha_vencimiento),
    placa: str(documento?.placa),
    kilometraje: str(documento?.kilometraje),
    descripcion: str(documento?.descripcion),
    subtotal: str(documento?.subtotal),
    iva: str(documento?.iva),
    total: str(documento?.total),
    estado: documento?.estado || "por_verificar",
    factura_electronica_ref: str(documento?.factura_electronica_ref),
    factura_id: documento?.factura_id || "",
    observaciones: str(documento?.observaciones)
  }));
  const [lineas, setLineas] = useState(() => {
    const d = documento?.detalle || [];
    return d.length ? d.map(l => ({
      cantidad: str(l.cantidad), descripcion: l.descripcion, valor_unitario: str(l.valor_unitario),
      valor_total: str(l.valor_total), producto_codigo: l.productos?.codigo || "", producto_id: l.producto_id, por_confirmar: l.por_confirmar
    })) : [];
  });
  const [archivos, setArchivos] = useState([]);
  const [confirmo, setConfirmo] = useState(false);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    supabase.from("empresas").select("id,nombre,plazo_pago_dias,activo").order("nombre")
      .then(({ data }) => setEmpresas(data || []));
    traerTodo(() => supabase.from("productos").select("id,codigo,descripcion_original").eq("activo", true).order("codigo"))
      .then(setProductos).catch(() => setProductos([]));
  }, []);

  useEffect(() => {
    if (!form.empresa_id) { setFacturas([]); return; }
    supabase.from("documentos").select("id,tipo,numero,fecha,total,estado")
      .eq("empresa_id", form.empresa_id).in("tipo", TIPOS_COBRABLES).neq("estado", "anulada")
      .order("fecha", { ascending: false }).limit(300)
      .then(({ data }) => setFacturas((data || []).filter(f => f.id !== documento?.id)));
  }, [form.empresa_id, documento?.id]);

  const empresa = empresas.find(e => e.id === form.empresa_id);
  const esCobrable = TIPOS_COBRABLES.includes(form.tipo);
  const admiteVinculo = ["cotizacion", "remision", "nota_credito", "otro"].includes(form.tipo);
  const estados = estadosPorTipo(form.tipo);
  const pasaAConfirmada = form.estado === "confirmada" && documento?.estado !== "confirmada";

  const upd = e => {
    const { name, value } = e.target;
    setForm(f => {
      const n = { ...f, [name]: value };
      if (name === "tipo" && !estadosPorTipo(value).includes(f.estado)) n.estado = "por_verificar";
      if (name === "tipo" && !["cotizacion", "remision", "nota_credito", "otro"].includes(value)) n.factura_id = "";
      return n;
    });
  };

  const sumaLineas = useMemo(() => lineas.reduce((a, l) => {
    const v = parseMoney(l.valor_total);
    return a + (Number.isFinite(v) ? v : 0);
  }, 0), [lineas]);
  const totalNum = parseMoney(form.total);

  function updLinea(i, campo, valor) {
    setLineas(ls => ls.map((l, j) => j === i ? { ...l, [campo]: valor } : l));
  }

  function calcularIva() {
    const t = parseMoney(form.total);
    if (!Number.isFinite(t)) { setError("Escribe primero el total."); return; }
    const sub = Math.round(t / 1.19);
    setForm(f => ({ ...f, subtotal: String(sub), iva: String(t - sub) }));
  }

  function sugerirVencimiento() {
    if (form.fecha && empresa?.plazo_pago_dias !== null && empresa?.plazo_pago_dias !== undefined)
      setForm(f => ({ ...f, fecha_vencimiento: sumarDias(f.fecha, empresa.plazo_pago_dias) }));
  }

  async function guardar(e) {
    e.preventDefault(); setError("");
    if (!form.empresa_id) { setError("Selecciona la empresa."); return; }
    const subtotal = parseMoney(form.subtotal), iva = parseMoney(form.iva), total = parseMoney(form.total);
    if ([subtotal, iva, total].some(Number.isNaN)) { setError("Revisa los valores: subtotal, IVA o total no son válidos."); return; }
    if ([subtotal, iva, total].some(v => v !== null && v < 0)) { setError("Los valores no pueden ser negativos."); return; }
    if (form.estado === "confirmada") {
      if (!form.numero.trim() || !form.fecha || total === null) { setError("Para confirmar el documento debe tener número, fecha y total."); return; }
      if (pasaAConfirmada && !confirmo) { setError("Marca la casilla de confirmación para registrar el documento como confirmado."); return; }
    }
    const lineasOk = [];
    for (const [i, l] of lineas.entries()) {
      if (!l.descripcion.trim() && !l.valor_total && !l.cantidad) continue;
      if (!l.descripcion.trim()) { setError(`El renglón ${i + 1} no tiene descripción.`); return; }
      const cant = parseCantidad(l.cantidad), vu = parseMoney(l.valor_unitario), vt = parseMoney(l.valor_total);
      if ([cant, vu, vt].some(Number.isNaN)) { setError(`Revisa los números del renglón ${i + 1}.`); return; }
      const prod = l.producto_codigo ? productos.find(p => p.codigo === l.producto_codigo) : null;
      if (l.producto_codigo && !prod) { setError(`El código "${l.producto_codigo}" del renglón ${i + 1} no existe en el catálogo.`); return; }
      lineasOk.push({ linea: lineasOk.length + 1, cantidad: cant, descripcion: l.descripcion.trim(), valor_unitario: vu, valor_total: vt, producto_id: prod?.id ?? null, por_confirmar: Boolean(l.por_confirmar) });
    }
    const payload = {
      empresa_id: form.empresa_id, tipo: form.tipo,
      numero: form.numero.trim() || null, fecha: form.fecha || null,
      fecha_vencimiento: esCobrable ? (form.fecha_vencimiento || null) : null,
      placa: form.placa.trim().toUpperCase() || null, kilometraje: form.kilometraje.trim() || null,
      descripcion: form.descripcion.trim() || null,
      subtotal, iva, total, estado: form.estado,
      factura_electronica_ref: form.factura_electronica_ref.trim() || null,
      factura_id: admiteVinculo && form.factura_id ? form.factura_id : null,
      observaciones: form.observaciones.trim() || null
    };
    setSaving(true);
    const r = editando
      ? await supabase.from("documentos").update(payload).eq("id", documento.id).select().single()
      : await supabase.from("documentos").insert(payload).select().single();
    if (r.error) { setSaving(false); setError(errorMsg(r.error)); return; }
    const doc = r.data;

    // Renglones: se reemplazan completos (quedan en auditoría).
    if (editando) {
      const del = await supabase.from("detalle_documento").delete().eq("documento_id", doc.id);
      if (del.error) { setSaving(false); setError("El documento se guardó, pero no se pudieron actualizar los renglones: " + errorMsg(del.error)); return; }
    }
    if (lineasOk.length) {
      const ins = await supabase.from("detalle_documento").insert(lineasOk.map(l => ({ ...l, documento_id: doc.id })));
      if (ins.error) { setSaving(false); setError("El documento se guardó, pero hubo un error con los renglones: " + errorMsg(ins.error)); return; }
    }
    if (archivos.length) {
      const up = await subirSoportes(archivos, { empresa_id: doc.empresa_id, documento_id: doc.id });
      if (up.errores.length) { setSaving(false); setError("El documento se guardó, pero algunos soportes fallaron: " + up.errores.join(" | ")); onSaved?.(doc, true); return; }
    }
    setSaving(false);
    onSaved?.(doc);
  }

  return (
    <Modal wide title={editando ? `Editar ${TIPOS_DOCUMENTO.find(t => t.value === form.tipo)?.label.toLowerCase()} ${documento.numero || ""}` : "Registrar documento"}
      subtitle="Si un dato no se lee con certeza en la foto, déjalo vacío o marca el documento “Por verificar”. No adivines valores." onClose={onClose}>
      <form onSubmit={guardar}>
        <div className="form-grid three">
          <label className="span-2">Empresa / cliente *<select name="empresa_id" value={form.empresa_id} onChange={upd} required disabled={Boolean(empresaId) && !editando}>
            <option value="">— Selecciona —</option>
            {empresas.filter(e => e.activo || e.id === form.empresa_id).map(e => <option key={e.id} value={e.id}>{e.nombre}</option>)}
          </select></label>
          <label>Tipo de documento *<select name="tipo" value={form.tipo} onChange={upd}>
            {TIPOS_DOCUMENTO.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
          </select></label>
          <label>Número<input name="numero" value={form.numero} onChange={upd} maxLength="50" placeholder="Ej. 19663" /></label>
          <label>Fecha<input type="date" name="fecha" value={form.fecha} onChange={upd} /></label>
          <label>Estado *<select name="estado" value={form.estado} onChange={upd}>
            {estados.map(s => <option key={s} value={s}>{ESTADOS[s].label}</option>)}
          </select></label>
          {esCobrable && <label>Fecha de vencimiento<input type="date" name="fecha_vencimiento" value={form.fecha_vencimiento} onChange={upd} />
            {empresa?.plazo_pago_dias != null && form.fecha && <button type="button" className="link-button small" onClick={sugerirVencimiento}>Usar plazo de {empresa.plazo_pago_dias} días</button>}</label>}
          <label>Placa del vehículo<input name="placa" value={form.placa} onChange={upd} maxLength="20" placeholder="Ej. JTY 264" /></label>
          <label>Kilometraje<input name="kilometraje" value={form.kilometraje} onChange={upd} maxLength="60" placeholder="Actual / próximo cambio" /></label>
          {form.tipo !== "factura" && <label>N.º factura electrónica anotado<input name="factura_electronica_ref" value={form.factura_electronica_ref} onChange={upd} maxLength="50" placeholder="Ej. 7926 (solo referencia)" /></label>}
          {admiteVinculo && <label>Vincular a factura registrada<select name="factura_id" value={form.factura_id} onChange={upd}>
            <option value="">— Sin vincular —</option>
            {facturas.map(f => <option key={f.id} value={f.id}>{f.tipo === "factura" ? "Factura" : "Cuenta de cobro"} {f.numero || "s/n"} · {fecha(f.fecha)} · {money(f.total)}{f.estado !== "confirmada" ? " (por verificar)" : ""}</option>)}
          </select></label>}
          <label className="span-3">Descripción general<input name="descripcion" value={form.descripcion} onChange={upd} placeholder="Ej. Graduada de frenos y engrase general" /></label>
        </div>

        <div className="lineas">
          <div className="list-toolbar"><h3>Renglones (opcional)</h3><button type="button" className="secondary small" onClick={() => setLineas(ls => [...ls, lineaVacia()])}>＋ Agregar renglón</button></div>
          {lineas.length > 0 && <div className="table-wrap"><table className="compact"><thead><tr><th>Cant.</th><th>Descripción</th><th>Código catálogo</th><th>Vr. unit.</th><th>Vr. total</th><th title="Dato por confirmar">¿Dudoso?</th><th></th></tr></thead><tbody>
            {lineas.map((l, i) => <tr key={i}>
              <td><input className="w-xs" value={l.cantidad} onChange={e => updLinea(i, "cantidad", e.target.value)} placeholder="1" /></td>
              <td><input value={l.descripcion} onChange={e => updLinea(i, "descripcion", e.target.value)} /></td>
              <td><input className="w-sm" list="productos-dl" value={l.producto_codigo} onChange={e => updLinea(i, "producto_codigo", e.target.value)} placeholder="Opcional" /></td>
              <td><input className="w-sm" value={l.valor_unitario} onChange={e => updLinea(i, "valor_unitario", e.target.value)} inputMode="decimal" /></td>
              <td><input className="w-sm" value={l.valor_total} onChange={e => updLinea(i, "valor_total", e.target.value)} inputMode="decimal" /></td>
              <td className="td-center"><input type="checkbox" checked={l.por_confirmar} onChange={e => updLinea(i, "por_confirmar", e.target.checked)} /></td>
              <td><button type="button" className="link-button danger-text" onClick={() => setLineas(ls => ls.filter((_, j) => j !== i))}>Quitar</button></td>
            </tr>)}
          </tbody></table></div>}
          <datalist id="productos-dl">{productos.map(p => <option key={p.id} value={p.codigo}>{p.descripcion_original || ""}</option>)}</datalist>
          {lineas.length > 0 && <p className="muted">Suma de renglones: <b>{money(sumaLineas)}</b>
            {Number.isFinite(totalNum) && totalNum !== null && Math.abs(sumaLineas - totalNum) > 1 && <span className="warn-text"> — no coincide con el total escrito ({money(totalNum)}). Revisa la foto.</span>}
            {(form.total === "" && sumaLineas > 0) && <button type="button" className="link-button small" onClick={() => setForm(f => ({ ...f, total: String(sumaLineas) }))}>Usar como total</button>}
          </p>}
        </div>

        <div className="form-grid three">
          <label>Subtotal<MoneyInput name="subtotal" value={form.subtotal} onChange={upd} /></label>
          <label>IVA<MoneyInput name="iva" value={form.iva} onChange={upd} /></label>
          <label>Total {form.estado === "confirmada" ? "*" : ""}<MoneyInput name="total" value={form.total} onChange={upd} />
            <button type="button" className="link-button small" onClick={calcularIva}>Separar IVA 19 % del total</button></label>
          <label className="span-3">Observaciones<textarea name="observaciones" rows="2" value={form.observaciones} onChange={upd} placeholder="Ej. Lectura del total dudosa; verificar con World Office" /></label>
          {!editando && <label className="span-3">Fotos / PDF del documento (puedes seleccionar varias)<input type="file" accept={ACCEPT} multiple onChange={e => setArchivos(Array.from(e.target.files || []))} />
            {archivos.length > 0 && <small className="muted">{archivos.length} archivo(s) seleccionados</small>}</label>}
        </div>

        {form.tipo === "cotizacion" && <p className="info-box">Una cotización <b>no suma a la cartera</b>, aunque esté aceptada o facturada. Para cobrarla, registra la factura (tipo “Factura”) con su valor real y vincula esta cotización a ella.</p>}
        {esCobrable && form.estado !== "confirmada" && <p className="info-box">Este documento <b>no suma al saldo</b> hasta que su estado sea “Confirmada”.</p>}
        {pasaAConfirmada && esCobrable && <label className="checkbox-label confirm-box"><input type="checkbox" checked={confirmo} onChange={e => setConfirmo(e.target.checked)} />
          Confirmo que este documento corresponde a una venta o servicio facturado a esta empresa, verificado contra World Office, y que el total {Number.isFinite(totalNum) && totalNum !== null ? `(${money(totalNum)}) ` : ""}es correcto. A partir de ahora sumará al saldo por cobrar.</label>}
        {pasaAConfirmada && !esCobrable && <label className="checkbox-label confirm-box"><input type="checkbox" checked={confirmo} onChange={e => setConfirmo(e.target.checked)} /> Confirmo que verifiqué los datos de este documento.</label>}

        <Alert>{error}</Alert>
        <div className="form-actions">
          <button type="button" className="secondary" onClick={onClose}>Cancelar</button>
          <button className="primary" disabled={saving}>{saving ? "Guardando..." : "Guardar documento"}</button>
        </div>
      </form>
    </Modal>
  );
}
