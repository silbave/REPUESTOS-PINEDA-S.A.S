import React, { useEffect, useState } from "react";
import { supabase } from "../supabase";
import PagoForm from "../components/PagoForm";
import { Alert, Empty, EstadoPagoBadge } from "../components/ui";
import { ESTADOS_PAGO, MEDIOS_PAGO, medioLabel, tipoLabel } from "../lib/constants";
import { errorMsg, fecha, money } from "../lib/format";
import { descargarCSV } from "../lib/csv";

export default function Pagos({ isAdmin }) {
  const [empresas, setEmpresas] = useState([]);
  const [filas, setFilas] = useState([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [modal, setModal] = useState(null);
  const [f, setF] = useState({ empresa_id: "", estado: "", medio: "", desde: "", hasta: "" });

  useEffect(() => { supabase.from("empresas").select("id,nombre").order("nombre").then(({ data }) => setEmpresas(data || [])); }, []);

  async function buscar() {
    setLoading(true); setError("");
    let q = supabase.from("pagos").select("*, empresas(nombre), aplicaciones_pago(id, valor, documento_id, documentos(numero, tipo))");
    if (f.empresa_id) q = q.eq("empresa_id", f.empresa_id);
    if (f.estado) q = q.eq("estado", f.estado);
    if (f.medio) q = q.eq("medio", f.medio);
    if (f.desde) q = q.gte("fecha", f.desde);
    if (f.hasta) q = q.lte("fecha", f.hasta);
    const { data, error } = await q.order("fecha", { ascending: false }).limit(1000);
    if (error) setError(errorMsg(error)); else setFilas(data || []);
    setLoading(false);
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { buscar(); }, [f]);

  const conf = filas.filter(p => p.estado === "confirmado").reduce((s, p) => s + Number(p.valor), 0);
  const porVer = filas.filter(p => p.estado === "por_verificar").reduce((s, p) => s + Number(p.valor), 0);

  function exportar() {
    descargarCSV("pagos_filtrados.csv", [
      { label: "Fecha", key: "fecha" }, { label: "Empresa", value: p => p.empresas?.nombre }, { label: "Valor", key: "valor" },
      { label: "Medio", value: p => medioLabel(p.medio) }, { label: "Referencia", key: "referencia" },
      { label: "Estado", value: p => ESTADOS_PAGO[p.estado]?.label },
      { label: "Aplicado a", value: p => (p.aplicaciones_pago || []).map(a => `${a.documentos?.numero}: ${a.valor}`).join(", ") },
      { label: "Observaciones", key: "observaciones" }
    ], filas);
  }

  return (
    <>
      <div className="page-heading">
        <div><p className="eyebrow">CARTERA</p><h1>Pagos y abonos</h1><p className="muted">Movimientos de dinero recibidos de las empresas. Solo los confirmados reducen saldos.</p></div>
        {isAdmin && <button className="primary" onClick={() => setModal({})}>＋ Registrar pago</button>}
      </div>
      <Alert>{error}</Alert>
      <section className="panel">
        <div className="filters wrap">
          <select value={f.empresa_id} onChange={e => setF({ ...f, empresa_id: e.target.value })}><option value="">Todas las empresas</option>{empresas.map(e => <option key={e.id} value={e.id}>{e.nombre}</option>)}</select>
          <select value={f.estado} onChange={e => setF({ ...f, estado: e.target.value })}><option value="">Todos los estados</option>{Object.entries(ESTADOS_PAGO).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select>
          <select value={f.medio} onChange={e => setF({ ...f, medio: e.target.value })}><option value="">Todos los medios</option>{MEDIOS_PAGO.map(m => <option key={m.value} value={m.value}>{m.label}</option>)}</select>
          <label className="inline-label">Desde<input type="date" value={f.desde} onChange={e => setF({ ...f, desde: e.target.value })} /></label>
          <label className="inline-label">Hasta<input type="date" value={f.hasta} onChange={e => setF({ ...f, hasta: e.target.value })} /></label>
          <button className="secondary" onClick={exportar} disabled={!filas.length}>Exportar CSV</button>
        </div>
        <p className="muted">{filas.length} pago(s) · Confirmados: <b>{money(conf)}</b> · Por verificar: <b>{money(porVer)}</b></p>
        {loading && <p className="muted">Cargando...</p>}
        {!loading && !filas.length && <Empty title="Sin pagos" />}
        {filas.length > 0 && <div className="table-wrap"><table><thead><tr><th>Fecha</th><th>Empresa</th><th className="num">Valor</th><th>Medio</th><th>Referencia</th><th>Estado</th><th>Aplicado a</th><th></th></tr></thead><tbody>
          {filas.map(p => <tr key={p.id}>
            <td>{fecha(p.fecha)}</td><td><a href={`#/empresas/${p.empresa_id}`}>{p.empresas?.nombre}</a></td><td className="num"><b>{money(p.valor)}</b></td>
            <td>{medioLabel(p.medio)}</td><td>{p.referencia || "—"}</td><td><EstadoPagoBadge estado={p.estado} /></td>
            <td>{p.aplicaciones_pago?.length ? p.aplicaciones_pago.map(a => <div key={a.id}><a href={`#/documentos/${a.documento_id}`}>{tipoLabel(a.documentos?.tipo)} {a.documentos?.numero}</a>: {money(a.valor)}</div>) : <span className="muted">Sin aplicar</span>}</td>
            <td>{isAdmin && p.estado !== "anulado" && <button className="link-button" onClick={() => setModal({ pago: p })}>Editar</button>}</td>
          </tr>)}
        </tbody></table></div>}
      </section>
      {modal && <PagoForm pago={modal.pago} onClose={() => setModal(null)} onSaved={() => { setModal(null); buscar(); }} />}
    </>
  );
}
