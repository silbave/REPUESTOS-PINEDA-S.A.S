import React, { useEffect, useState } from "react";
import { supabase } from "../supabase";
import DocumentoForm from "../components/DocumentoForm";
import { Alert, Empty, EstadoBadge, EstadoPagoDocBadge } from "../components/ui";
import { ESTADOS, ESTADOS_PAGO_DOC, TIPOS_DOCUMENTO, tipoLabel } from "../lib/constants";
import { errorMsg, fecha, money } from "../lib/format";
import { descargarCSV } from "../lib/csv";
import { ir } from "../lib/nav";

const LIMITE = 1000;

export default function Documentos({ isAdmin }) {
  const [empresas, setEmpresas] = useState([]);
  const [filas, setFilas] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [nuevo, setNuevo] = useState(false);
  const [f, setF] = useState(() => {
    // Permite abrir la lista ya filtrada, p. ej. #/documentos?estado=por_verificar
    const qs = new URLSearchParams(window.location.hash.split("?")[1] || "");
    return { empresa_id: "", tipo: qs.get("tipo") || "", estado: qs.get("estado") || "", estado_pago: qs.get("estado_pago") || "", desde: "", hasta: "", placa: "", numero: "" };
  });

  useEffect(() => { supabase.from("empresas").select("id,nombre").order("nombre").then(({ data }) => setEmpresas(data || [])); }, []);

  async function buscar() {
    setLoading(true); setError("");
    let q = supabase.from("v_documentos_saldo").select("*");
    if (f.empresa_id) q = q.eq("empresa_id", f.empresa_id);
    if (f.tipo) q = q.eq("tipo", f.tipo);
    if (f.estado) q = q.eq("estado", f.estado);
    if (f.estado_pago) q = q.eq("estado_pago", f.estado_pago);
    if (f.desde) q = q.gte("fecha", f.desde);
    if (f.hasta) q = q.lte("fecha", f.hasta);
    if (f.placa.trim()) q = q.ilike("placa", `%${f.placa.trim()}%`);
    const numero = f.numero.replace(/[,()%*]/g, "").trim();
    if (numero) q = q.or(`numero.ilike.%${numero}%,factura_electronica_ref.ilike.%${numero}%`);
    const { data, error } = await q.order("fecha", { ascending: false, nullsFirst: true }).limit(LIMITE);
    if (error) setError(errorMsg(error)); else setFilas(data || []);
    setLoading(false);
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { buscar(); }, [f.empresa_id, f.tipo, f.estado, f.estado_pago, f.desde, f.hasta]);

  const tot = filas.reduce((a, d) => ({
    total: a.total + (d.estado !== "anulada" ? Number(d.total || 0) : 0),
    cobrable: a.cobrable + Number(d.valor_cobrable || 0), saldo: a.saldo + Number(d.saldo || 0)
  }), { total: 0, cobrable: 0, saldo: 0 });

  function exportar() {
    descargarCSV("documentos_filtrados.csv", [
      { label: "Empresa", key: "empresa_nombre" }, { label: "Tipo", value: d => tipoLabel(d.tipo) }, { label: "Número", key: "numero" },
      { label: "Fecha", key: "fecha" }, { label: "Vencimiento", key: "fecha_vencimiento" }, { label: "Placa", key: "placa" },
      { label: "Descripción", key: "descripcion" }, { label: "Subtotal", key: "subtotal" }, { label: "IVA", key: "iva" }, { label: "Total", key: "total" },
      { label: "Estado", value: d => ESTADOS[d.estado]?.label }, { label: "Cartera", value: d => ESTADOS_PAGO_DOC[d.estado_pago]?.label },
      { label: "Pagado", key: "valor_pagado" }, { label: "Saldo", key: "saldo" }, { label: "Ref. FE", key: "factura_electronica_ref" },
      { label: "Soportes", key: "num_soportes" }, { label: "Observaciones", key: "observaciones" }
    ], filas);
  }

  return (
    <>
      <div className="page-heading">
        <div><p className="eyebrow">CONSULTAS</p><h1>Documentos</h1><p className="muted">Cotizaciones, facturas, cuentas de cobro, remisiones y demás documentos de todas las empresas.</p></div>
        {isAdmin && <button className="primary" onClick={() => setNuevo(true)}>＋ Documento</button>}
      </div>
      <Alert>{error}</Alert>
      <section className="panel">
        <div className="filters wrap">
          <select value={f.empresa_id} onChange={e => setF({ ...f, empresa_id: e.target.value })}><option value="">Todas las empresas</option>{empresas.map(e => <option key={e.id} value={e.id}>{e.nombre}</option>)}</select>
          <select value={f.tipo} onChange={e => setF({ ...f, tipo: e.target.value })}><option value="">Todos los tipos</option>{TIPOS_DOCUMENTO.map(t => <option key={t.value} value={t.value}>{tipoLabel(t.value)}</option>)}</select>
          <select value={f.estado} onChange={e => setF({ ...f, estado: e.target.value })}><option value="">Todos los estados</option>{Object.entries(ESTADOS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select>
          <select value={f.estado_pago} onChange={e => setF({ ...f, estado_pago: e.target.value })}><option value="">Cartera: todos</option>{Object.entries(ESTADOS_PAGO_DOC).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select>
          <label className="inline-label">Desde<input type="date" value={f.desde} onChange={e => setF({ ...f, desde: e.target.value })} /></label>
          <label className="inline-label">Hasta<input type="date" value={f.hasta} onChange={e => setF({ ...f, hasta: e.target.value })} /></label>
          <input placeholder="Placa" value={f.placa} onChange={e => setF({ ...f, placa: e.target.value })} onKeyDown={e => e.key === "Enter" && buscar()} className="w-sm" />
          <input placeholder="Número o FE" value={f.numero} onChange={e => setF({ ...f, numero: e.target.value })} onKeyDown={e => e.key === "Enter" && buscar()} className="w-sm" />
          <button className="secondary" onClick={buscar}>Buscar</button>
          <button className="secondary" onClick={exportar} disabled={!filas.length}>Exportar CSV</button>
        </div>
        <p className="muted">{filas.length} documento(s){filas.length === LIMITE ? ` (se muestran los primeros ${LIMITE}; usa filtros)` : ""} · Total documentos: {money(tot.total)} · Cobrable confirmado: {money(tot.cobrable)} · Saldo: {money(tot.saldo)}</p>
        {loading && <p className="muted">Buscando...</p>}
        {!loading && !filas.length && <Empty title="Sin resultados" />}
        {filas.length > 0 && <div className="table-wrap"><table className="clickable"><thead><tr><th>Empresa</th><th>Tipo</th><th>Número</th><th>Fecha</th><th>Placa</th><th className="num">Total</th><th>Estado</th><th>Cartera</th><th className="num">Saldo</th><th>Fotos</th></tr></thead><tbody>
          {filas.map(d => <tr key={d.id} onClick={() => ir(`/documentos/${d.id}`)}>
            <td>{d.empresa_nombre}</td><td>{tipoLabel(d.tipo)}</td><td className="code">{d.numero || "s/n"}</td><td>{fecha(d.fecha)}</td><td>{d.placa || "—"}</td>
            <td className="num">{money(d.total)}</td><td><EstadoBadge estado={d.estado} /></td><td><EstadoPagoDocBadge estado={d.estado_pago} /></td>
            <td className="num">{d.es_cobrable ? money(d.saldo) : "—"}</td><td>{d.num_soportes || "—"}</td>
          </tr>)}
        </tbody></table></div>}
      </section>
      {nuevo && <DocumentoForm onClose={() => setNuevo(false)} onSaved={doc => { setNuevo(false); ir(`/documentos/${doc.id}`); }} />}
    </>
  );
}
