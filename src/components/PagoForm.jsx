import React, { useEffect, useMemo, useState } from "react";
import { supabase } from "../supabase";
import { MEDIOS_PAGO } from "../lib/constants";
import { errorMsg, fecha, hoy, money, parseMoney } from "../lib/format";
import { ACCEPT, subirSoportes } from "../lib/storage";
import { Alert, Modal, MoneyInput } from "./ui";

const str = v => (v === null || v === undefined ? "" : String(v));

/**
 * Registrar o editar un pago/abono de una empresa y repartirlo entre sus facturas.
 * Props: pago? (con aplicaciones), empresaId?, documentoId? (preseleccionar), onClose, onSaved
 */
export default function PagoForm({ pago, empresaId, documentoId, onClose, onSaved }) {
  const editando = Boolean(pago);
  const [empresas, setEmpresas] = useState([]);
  const [docs, setDocs] = useState([]);
  const [form, setForm] = useState({
    empresa_id: pago?.empresa_id || empresaId || "",
    fecha: str(pago?.fecha) || hoy(),
    valor: str(pago?.valor),
    medio: pago?.medio || "transferencia",
    referencia: str(pago?.referencia),
    estado: pago?.estado || "por_verificar",
    observaciones: str(pago?.observaciones)
  });
  // aplicaciones: { [documento_id]: "valor escrito" }
  const [apl, setApl] = useState(() => {
    const m = {};
    for (const a of pago?.aplicaciones_pago || []) m[a.documento_id] = String(a.valor);
    return m;
  });
  const [archivos, setArchivos] = useState([]);
  const [confirmo, setConfirmo] = useState(false);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    supabase.from("empresas").select("id,nombre,activo").order("nombre").then(({ data }) => setEmpresas(data || []));
  }, []);

  useEffect(() => {
    if (!form.empresa_id) { setDocs([]); return; }
    // Facturas/cuentas de cobro confirmadas con saldo, más las que este pago ya tiene aplicadas.
    supabase.from("v_documentos_saldo").select("id,tipo,numero,fecha,fecha_vencimiento,total,saldo,valor_pagado,estado_pago")
      .eq("empresa_id", form.empresa_id).eq("es_cobrable", true).order("fecha", { ascending: true })
      .then(({ data, error }) => {
        if (error) { setError(errorMsg(error)); return; }
        const propios = new Set((pago?.aplicaciones_pago || []).map(a => a.documento_id));
        setDocs((data || []).filter(d => Number(d.saldo) > 0 || propios.has(d.id)));
        if (documentoId && !editando) setApl(a => ({ ...a, [documentoId]: a[documentoId] ?? "" }));
      });
  }, [form.empresa_id, pago, documentoId, editando]);

  const valorNum = parseMoney(form.valor);
  const aplicadoAntes = useMemo(() => {
    // Lo que ESTE pago ya tenía aplicado a cada documento (para calcular el máximo disponible).
    const m = {};
    for (const a of pago?.aplicaciones_pago || []) m[a.documento_id] = Number(a.valor);
    return m;
  }, [pago]);
  const pagoEstabaConfirmado = pago?.estado === "confirmado";
  const maxDoc = d => Number(d.saldo) + (pagoEstabaConfirmado ? (aplicadoAntes[d.id] || 0) : 0);

  const totalAplicado = Object.values(apl).reduce((s, v) => { const n = parseMoney(v); return s + (Number.isFinite(n) ? n : 0); }, 0);
  const sinAplicar = (Number.isFinite(valorNum) ? valorNum : 0) - totalAplicado;

  const upd = e => setForm(f => ({ ...f, [e.target.name]: e.target.value }));

  function distribuir() {
    if (!Number.isFinite(valorNum) || !valorNum) { setError("Escribe primero el valor del pago."); return; }
    let resto = valorNum;
    const m = {};
    for (const d of docs) {
      if (resto <= 0) break;
      const v = Math.min(resto, maxDoc(d));
      if (v > 0) { m[d.id] = String(v); resto -= v; }
    }
    setApl(m); setError("");
  }

  async function guardar(e) {
    e.preventDefault(); setError("");
    if (!form.empresa_id) { setError("Selecciona la empresa."); return; }
    if (!form.fecha) { setError("La fecha del pago es obligatoria."); return; }
    if (!Number.isFinite(valorNum) || valorNum === null || valorNum <= 0) { setError("El valor del pago debe ser mayor que cero."); return; }
    const nuevas = {};
    for (const [docId, v] of Object.entries(apl)) {
      const n = parseMoney(v);
      if (n === null || n === 0) continue;
      if (!Number.isFinite(n) || n < 0) { setError("Hay valores aplicados no válidos."); return; }
      const d = docs.find(x => x.id === docId);
      if (d && n > maxDoc(d) + 0.001) { setError(`Lo aplicado a ${d.numero} (${money(n)}) supera su saldo (${money(maxDoc(d))}).`); return; }
      nuevas[docId] = n;
    }
    const suma = Object.values(nuevas).reduce((a, b) => a + b, 0);
    if (suma > valorNum + 0.001) { setError(`Lo aplicado (${money(suma)}) supera el valor del pago (${money(valorNum)}).`); return; }
    if (form.estado === "confirmado" && !pagoEstabaConfirmado && !confirmo) { setError("Marca la casilla para confirmar que el pago fue verificado."); return; }

    const payload = {
      empresa_id: form.empresa_id, fecha: form.fecha, valor: valorNum, medio: form.medio,
      referencia: form.referencia.trim() || null, estado: form.estado, observaciones: form.observaciones.trim() || null
    };
    setSaving(true);
    try {
      let pagoId = pago?.id;
      const previas = {};
      for (const a of pago?.aplicaciones_pago || []) previas[a.documento_id] = a;

      // 1) Quitar o reducir aplicaciones primero (para no chocar con los límites).
      for (const [docId, a] of Object.entries(previas)) {
        const n = nuevas[docId];
        if (n === undefined) {
          const r = await supabase.from("aplicaciones_pago").delete().eq("id", a.id); if (r.error) throw r.error;
        } else if (n < Number(a.valor)) {
          const r = await supabase.from("aplicaciones_pago").update({ valor: n }).eq("id", a.id); if (r.error) throw r.error;
        }
      }
      // 2) Guardar el pago.
      if (editando) {
        const r = await supabase.from("pagos").update(payload).eq("id", pagoId); if (r.error) throw r.error;
      } else {
        const r = await supabase.from("pagos").insert(payload).select().single(); if (r.error) throw r.error;
        pagoId = r.data.id;
      }
      // 3) Aumentar o crear aplicaciones.
      for (const [docId, n] of Object.entries(nuevas)) {
        const a = previas[docId];
        if (!a) {
          const r = await supabase.from("aplicaciones_pago").insert({ pago_id: pagoId, documento_id: docId, valor: n }); if (r.error) throw r.error;
        } else if (n > Number(a.valor)) {
          const r = await supabase.from("aplicaciones_pago").update({ valor: n }).eq("id", a.id); if (r.error) throw r.error;
        }
      }
      if (archivos.length) {
        const up = await subirSoportes(archivos, { empresa_id: form.empresa_id, pago_id: pagoId });
        if (up.errores.length) throw new Error("El pago se guardó, pero algunos soportes fallaron: " + up.errores.join(" | "));
      }
      setSaving(false);
      onSaved?.();
    } catch (err) {
      setSaving(false);
      setError(errorMsg(err));
    }
  }

  return (
    <Modal wide title={editando ? "Editar pago / abono" : "Registrar pago / abono"}
      subtitle="Cada pago es un movimiento separado. Solo los pagos “Confirmados” reducen el saldo." onClose={onClose}>
      <form onSubmit={guardar}>
        <div className="form-grid three">
          <label className="span-2">Empresa / cliente *<select name="empresa_id" value={form.empresa_id} onChange={e => { upd(e); setApl({}); }} required disabled={Boolean(empresaId) || editando}>
            <option value="">— Selecciona —</option>
            {empresas.filter(e => e.activo || e.id === form.empresa_id).map(e => <option key={e.id} value={e.id}>{e.nombre}</option>)}
          </select></label>
          <label>Fecha del pago *<input type="date" name="fecha" value={form.fecha} onChange={upd} required /></label>
          <label>Valor recibido *<MoneyInput name="valor" value={form.valor} onChange={upd} required /></label>
          <label>Medio<select name="medio" value={form.medio} onChange={upd}>{MEDIOS_PAGO.map(m => <option key={m.value} value={m.value}>{m.label}</option>)}</select></label>
          <label>Referencia / comprobante<input name="referencia" value={form.referencia} onChange={upd} maxLength="120" placeholder="N.º transacción, recibo, cheque" /></label>
          <label>Estado<select name="estado" value={form.estado} onChange={upd}>
            <option value="por_verificar">Por verificar (no descuenta saldo)</option>
            <option value="confirmado">Confirmado (descuenta saldo)</option>
            {editando && <option value="anulado">Anulado</option>}
          </select></label>
          <label className="span-2">Observaciones<input name="observaciones" value={form.observaciones} onChange={upd} /></label>
        </div>

        <div className="lineas">
          <div className="list-toolbar">
            <div><h3>Aplicar a facturas</h3><p className="muted">Reparte el pago entre las facturas/cuentas de cobro confirmadas con saldo. Lo que no se aplique queda como abono sin aplicar (anticipo).</p></div>
            <button type="button" className="secondary small" onClick={distribuir} disabled={!docs.length}>Repartir a las más antiguas</button>
          </div>
          {!form.empresa_id && <p className="muted">Selecciona la empresa.</p>}
          {form.empresa_id && !docs.length && <p className="muted">Esta empresa no tiene facturas confirmadas con saldo. El pago quedará como abono sin aplicar.</p>}
          {docs.length > 0 && <div className="table-wrap"><table className="compact"><thead><tr><th>Documento</th><th>Fecha</th><th>Vence</th><th className="num">Total</th><th className="num">Saldo disponible</th><th>Aplicar</th></tr></thead><tbody>
            {docs.map(d => <tr key={d.id}>
              <td><b>{d.tipo === "factura" ? "Factura" : "Cta. cobro"} {d.numero}</b></td>
              <td>{fecha(d.fecha)}</td><td>{fecha(d.fecha_vencimiento)}</td>
              <td className="num">{money(d.total)}</td><td className="num">{money(maxDoc(d))}</td>
              <td><input className="w-sm" inputMode="decimal" value={apl[d.id] ?? ""} onChange={e => setApl(a => ({ ...a, [d.id]: e.target.value }))} placeholder="0" /></td>
            </tr>)}
          </tbody></table></div>}
          <p className="muted">Aplicado: <b>{money(totalAplicado)}</b> · Sin aplicar: <b className={sinAplicar < 0 ? "warn-text" : ""}>{money(sinAplicar)}</b></p>
        </div>

        {!editando && <label>Soporte del pago (foto del comprobante, PDF)<input type="file" accept={ACCEPT} multiple onChange={e => setArchivos(Array.from(e.target.files || []))} /></label>}
        {form.estado === "confirmado" && !pagoEstabaConfirmado && <label className="checkbox-label confirm-box"><input type="checkbox" checked={confirmo} onChange={e => setConfirmo(e.target.checked)} />
          Confirmo que verifiqué este pago (extracto bancario, recibo o comprobante) y que el valor recibido es correcto.</label>}
        <Alert>{error}</Alert>
        <div className="form-actions">
          <button type="button" className="secondary" onClick={onClose}>Cancelar</button>
          <button className="primary" disabled={saving}>{saving ? "Guardando..." : "Guardar pago"}</button>
        </div>
      </form>
    </Modal>
  );
}
