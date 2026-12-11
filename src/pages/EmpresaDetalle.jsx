import React, { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "../supabase";
import EmpresaForm from "../components/EmpresaForm";
import DocumentoForm from "../components/DocumentoForm";
import PagoForm from "../components/PagoForm";
import Soportes from "../components/Soportes";
import { Alert, Empty, EstadoBadge, EstadoPagoBadge, EstadoPagoDocBadge, Saldo, Stat } from "../components/ui";
import { ESTADOS, TIPOS_DOCUMENTO, medioLabel, tipoLabel } from "../lib/constants";
import { errorMsg, fecha, money, normalizar } from "../lib/format";
import { descargarCSV } from "../lib/csv";
import { ir } from "../lib/nav";

export default function EmpresaDetalle({ id, isAdmin }) {
  const [empresa, setEmpresa] = useState(null);
  const [cuenta, setCuenta] = useState(null);
  const [docs, setDocs] = useState([]);
  const [pagos, setPagos] = useState([]);
  const [tab, setTab] = useState("documentos");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [modal, setModal] = useState(null); // {tipo:'empresa'|'doc'|'pago', data?}
  const [f, setF] = useState({ tipo: "", estado: "", desde: "", hasta: "", texto: "" });

  const cargar = useCallback(async () => {
    setLoading(true); setError("");
    const [e, c, d, p] = await Promise.all([
      supabase.from("empresas").select("*").eq("id", id).single(),
      supabase.from("v_estado_cuenta_empresas").select("*").eq("empresa_id", id).single(),
      supabase.from("v_documentos_saldo").select("*").eq("empresa_id", id).order("fecha", { ascending: false, nullsFirst: true }).order("created_at", { ascending: false }),
      supabase.from("pagos").select("*, aplicaciones_pago(id, valor, documento_id, documentos(numero, tipo))").eq("empresa_id", id).order("fecha", { ascending: false })
    ]);
    const err = e.error || c.error || d.error || p.error;
    if (err) setError(errorMsg(err));
    setEmpresa(e.data); setCuenta(c.data); setDocs(d.data || []); setPagos(p.data || []);
    setLoading(false);
  }, [id]);

  useEffect(() => { cargar(); }, [cargar]);

  const docsFiltrados = useMemo(() => {
    const t = normalizar(f.texto);
    return docs.filter(d =>
      (!f.tipo || d.tipo === f.tipo) && (!f.estado || d.estado === f.estado) &&
      (!f.desde || (d.fecha && d.fecha >= f.desde)) && (!f.hasta || (d.fecha && d.fecha <= f.hasta)) &&
      (!t || [d.numero, d.placa, d.descripcion, d.factura_electronica_ref, d.observaciones].some(v => normalizar(v).includes(t))));
  }, [docs, f]);

  // Estado de cuenta cronológico: cargos (facturas confirmadas) y abonos (pagos confirmados, notas crédito).
  const movimientos = useMemo(() => {
    const m = [];
    for (const d of docs) {
      if (d.es_cobrable) m.push({ fecha: d.fecha, orden: 0, concepto: `${tipoLabel(d.tipo)} ${d.numero}`, cargo: Number(d.total), abono: 0, link: `/documentos/${d.id}` });
      if (d.tipo === "nota_credito" && d.estado === "confirmada") m.push({ fecha: d.fecha, orden: 1, concepto: `Nota crédito ${d.numero}`, cargo: 0, abono: Number(d.total), link: `/documentos/${d.id}` });
    }
    for (const p of pagos) if (p.estado === "confirmado") m.push({ fecha: p.fecha, orden: 2, concepto: `Pago ${medioLabel(p.medio)}${p.referencia ? " · " + p.referencia : ""}`, cargo: 0, abono: Number(p.valor) });
    m.sort((a, b) => (a.fecha || "").localeCompare(b.fecha || "") || a.orden - b.orden);
    let saldo = 0;
    for (const x of m) { saldo += x.cargo - x.abono; x.saldo = saldo; }
    return m;
  }, [docs, pagos]);

  const edades = useMemo(() => {
    const r = { corriente: 0, d30: 0, d60: 0, d90: 0, mas90: 0 };
    for (const d of docs) {
      const s = Number(d.saldo); if (!(s > 0)) continue;
      const dias = d.dias_vencido ?? 0;
      if (d.fecha_vencimiento && dias <= 0) r.corriente += s;
      else if (dias <= 30) r.d30 += s; else if (dias <= 60) r.d60 += s; else if (dias <= 90) r.d90 += s; else r.mas90 += s;
    }
    return r;
  }, [docs]);

  async function anularPago(p) {
    if (!window.confirm(`¿Anular el pago de ${money(p.valor)} del ${fecha(p.fecha)}? Dejará de descontarse del saldo. Queda registrado en la auditoría.`)) return;
    const r = await supabase.from("pagos").update({ estado: "anulado" }).eq("id", p.id);
    if (r.error) setError(errorMsg(r.error)); else cargar();
  }

  function exportarDocs() {
    descargarCSV(`documentos_${empresa?.nombre || "empresa"}.csv`, [
      { label: "Tipo", value: d => tipoLabel(d.tipo) }, { label: "Número", key: "numero" }, { label: "Fecha", key: "fecha" },
      { label: "Placa", key: "placa" }, { label: "Descripción", key: "descripcion" }, { label: "Total", key: "total" },
      { label: "Estado", value: d => ESTADOS[d.estado]?.label }, { label: "Ref. factura electrónica", key: "factura_electronica_ref" },
      { label: "Cobrable", value: d => d.es_cobrable ? "Sí" : "No" }, { label: "Pagado", key: "valor_pagado" }, { label: "Saldo", key: "saldo" },
      { label: "Soportes", key: "num_soportes" }
    ], docsFiltrados);
  }

  function exportarCuenta() {
    descargarCSV(`estado_cuenta_${empresa?.nombre || "empresa"}.csv`, [
      { label: "Fecha", key: "fecha" }, { label: "Concepto", key: "concepto" },
      { label: "Cargo", key: "cargo" }, { label: "Abono", key: "abono" }, { label: "Saldo", key: "saldo" }
    ], movimientos);
  }

  if (loading && !empresa) return <p className="muted">Cargando empresa...</p>;
  if (!empresa) return <><Alert>{error || "Empresa no encontrada."}</Alert><a href="#/empresas">← Volver</a></>;

  const porVerificar = docs.filter(d => d.estado === "por_verificar").length + pagos.filter(p => p.estado === "por_verificar").length;

  return (
    <>
      <div className="page-heading">
        <div>
          <p className="eyebrow"><a href="#/empresas">EMPRESAS</a> / ESTADO DE CUENTA</p>
          <h1>{empresa.nombre}</h1>
          <p className="muted">{empresa.tipo_identificacion}{empresa.identificacion ? ` ${empresa.identificacion}` : ""}{empresa.contacto ? ` · ${empresa.contacto}` : ""}{empresa.telefono ? ` · ${empresa.telefono}` : ""}{empresa.plazo_pago_dias != null ? ` · Plazo ${empresa.plazo_pago_dias} días` : ""}</p>
          {empresa.datos_por_confirmar && <span className="badge warn">Datos de la empresa por confirmar</span>}
        </div>
        {isAdmin && <div className="button-row">
          <button className="secondary" onClick={() => setModal({ tipo: "empresa" })}>Editar ficha</button>
          <button className="secondary" onClick={() => setModal({ tipo: "pago" })}>＋ Pago / abono</button>
          <button className="primary" onClick={() => setModal({ tipo: "doc" })}>＋ Documento</button>
        </div>}
      </div>
      <Alert>{error}</Alert>
      {porVerificar > 0 && <p className="alert warnbox">Hay {porVerificar} registro(s) “Por verificar”. No suman ni descuentan del saldo hasta que se confirmen.</p>}

      {cuenta && <section className="stats-grid five">
        <Stat label="Cotizado (informativo)" value={money(cuenta.total_cotizado)} hint={`${cuenta.cotizaciones_abiertas} cotización(es) abiertas · no es deuda`} />
        <Stat label="Facturado confirmado" value={money(cuenta.total_facturado)} hint={`${cuenta.facturas_confirmadas} documento(s)${Number(cuenta.total_notas_credito) ? ` · NC ${money(cuenta.total_notas_credito)}` : ""}`} />
        <Stat label="Pagado confirmado" value={money(cuenta.total_pagado)} hint={Number(cuenta.pagos_sin_aplicar) > 0 ? `${money(cuenta.pagos_sin_aplicar)} sin aplicar` : "Último: " + fecha(cuenta.ultimo_pago)} />
        <Stat label={Number(cuenta.saldo) < 0 ? "Saldo a favor del cliente" : "Saldo pendiente"} value={<Saldo value={cuenta.saldo} />} tone={Number(cuenta.saldo) > 0 ? "danger" : "ok"} />
        <Stat label="Pagos por verificar" value={money(cuenta.valor_pagos_por_verificar)} hint={`${cuenta.pagos_por_verificar} pago(s) · aún no descuentan`} tone={cuenta.pagos_por_verificar ? "warn" : ""} />
      </section>}

      <div className="tabs">
        {[["documentos", `Documentos (${docs.length})`], ["pagos", `Pagos y abonos (${pagos.length})`], ["cuenta", "Estado de cuenta"], ["soportes", "Soportes generales"], ["ficha", "Ficha"]].map(([k, l]) =>
          <button key={k} className={tab === k ? "tab active" : "tab"} onClick={() => setTab(k)}>{l}</button>)}
      </div>

      {tab === "documentos" && <section className="panel">
        <div className="filters wrap">
          <select value={f.tipo} onChange={e => setF({ ...f, tipo: e.target.value })}><option value="">Todos los tipos</option>{TIPOS_DOCUMENTO.map(t => <option key={t.value} value={t.value}>{tipoLabel(t.value)}</option>)}</select>
          <select value={f.estado} onChange={e => setF({ ...f, estado: e.target.value })}><option value="">Todos los estados</option>{Object.entries(ESTADOS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select>
          <label className="inline-label">Desde<input type="date" value={f.desde} onChange={e => setF({ ...f, desde: e.target.value })} /></label>
          <label className="inline-label">Hasta<input type="date" value={f.hasta} onChange={e => setF({ ...f, hasta: e.target.value })} /></label>
          <input className="search" placeholder="Número, placa, descripción..." value={f.texto} onChange={e => setF({ ...f, texto: e.target.value })} />
          <button className="secondary" onClick={exportarDocs} disabled={!docsFiltrados.length}>Exportar CSV</button>
        </div>
        {!docsFiltrados.length ? <Empty title="Sin documentos">{isAdmin ? "Registra una cotización, factura u otro documento con sus fotos." : ""}</Empty> :
          <div className="table-wrap"><table className="clickable"><thead><tr><th>Tipo</th><th>Número</th><th>Fecha</th><th>Placa</th><th>Descripción</th><th className="num">Total</th><th>Estado</th><th>Cartera</th><th className="num">Saldo</th><th>Fotos</th></tr></thead><tbody>
            {docsFiltrados.map(d => <tr key={d.id} onClick={() => ir(`/documentos/${d.id}`)}>
              <td>{tipoLabel(d.tipo)}</td><td className="code">{d.numero || "s/n"}</td><td>{fecha(d.fecha)}</td><td>{d.placa || "—"}</td>
              <td className="ellipsis">{d.descripcion || (d.factura_electronica_ref ? `FE ${d.factura_electronica_ref}` : "—")}</td>
              <td className="num">{money(d.total)}</td><td><EstadoBadge estado={d.estado} /></td>
              <td><EstadoPagoDocBadge estado={d.estado_pago} /></td>
              <td className="num">{d.es_cobrable ? money(d.saldo) : "—"}</td><td>{d.num_soportes || "—"}</td>
            </tr>)}
          </tbody></table></div>}
        <p className="muted">Total filtrado: {money(docsFiltrados.reduce((s, d) => s + Number(d.total || 0), 0))} · Saldo filtrado: {money(docsFiltrados.reduce((s, d) => s + Number(d.saldo || 0), 0))}</p>
      </section>}

      {tab === "pagos" && <section className="panel">
        {!pagos.length ? <Empty title="Sin pagos registrados" /> :
          <div className="table-wrap"><table><thead><tr><th>Fecha</th><th className="num">Valor</th><th>Medio</th><th>Referencia</th><th>Estado</th><th>Aplicado a</th><th></th></tr></thead><tbody>
            {pagos.map(p => <tr key={p.id}>
              <td>{fecha(p.fecha)}</td><td className="num"><b>{money(p.valor)}</b></td><td>{medioLabel(p.medio)}</td><td>{p.referencia || "—"}</td>
              <td><EstadoPagoBadge estado={p.estado} /></td>
              <td>{p.aplicaciones_pago?.length ? p.aplicaciones_pago.map(a => <div key={a.id}><a href={`#/documentos/${a.documento_id}`}>{tipoLabel(a.documentos?.tipo)} {a.documentos?.numero}</a>: {money(a.valor)}</div>) : <span className="muted">Sin aplicar (anticipo)</span>}</td>
              <td className="nowrap">
                <button className="link-button" onClick={() => setModal({ tipo: "verPago", data: p })}>Soportes</button>
                {isAdmin && p.estado !== "anulado" && <><button className="link-button" onClick={() => setModal({ tipo: "pago", data: p })}>Editar</button>
                  <button className="link-button danger-text" onClick={() => anularPago(p)}>Anular</button></>}
              </td>
            </tr>)}
          </tbody></table></div>}
      </section>}

      {tab === "cuenta" && <section className="panel printable">
        <div className="list-toolbar">
          <div><h2>Estado de cuenta — {empresa.nombre}</h2><p className="muted">Solo documentos confirmados y pagos confirmados. Las cotizaciones no aparecen porque no son deuda.</p></div>
          <div className="button-row no-print"><button className="secondary" onClick={exportarCuenta}>Exportar CSV</button><button className="secondary" onClick={() => window.print()}>Imprimir</button></div>
        </div>
        <div className="aging">
          <div><span>Sin vencer</span><b>{money(edades.corriente)}</b></div>
          <div><span>0–30 días</span><b>{money(edades.d30)}</b></div>
          <div><span>31–60 días</span><b>{money(edades.d60)}</b></div>
          <div><span>61–90 días</span><b>{money(edades.d90)}</b></div>
          <div><span>Más de 90</span><b>{money(edades.mas90)}</b></div>
        </div>
        {!movimientos.length ? <Empty title="Sin movimientos confirmados" /> :
          <div className="table-wrap"><table><thead><tr><th>Fecha</th><th>Concepto</th><th className="num">Cargo</th><th className="num">Abono</th><th className="num">Saldo</th></tr></thead><tbody>
            {movimientos.map((m, i) => <tr key={i}><td>{fecha(m.fecha)}</td><td>{m.link ? <a href={`#${m.link}`}>{m.concepto}</a> : m.concepto}</td>
              <td className="num">{m.cargo ? money(m.cargo) : ""}</td><td className="num">{m.abono ? money(m.abono) : ""}</td><td className="num"><Saldo value={m.saldo} /></td></tr>)}
          </tbody></table></div>}
        <p className="muted">Generado el {new Date().toLocaleString("es-CO")}. Antigüedad calculada con la fecha de vencimiento (o la fecha del documento si no tiene vencimiento).</p>
      </section>}

      {tab === "soportes" && <section className="panel"><Soportes empresaId={id} soloGenerales isAdmin={isAdmin} /></section>}

      {tab === "ficha" && <section className="panel">
        <dl className="ficha">
          <dt>Razón social</dt><dd>{empresa.nombre}</dd>
          <dt>Identificación</dt><dd>{empresa.tipo_identificacion} {empresa.identificacion || "—"}</dd>
          <dt>Contacto</dt><dd>{empresa.contacto || "—"}</dd><dt>Teléfono</dt><dd>{empresa.telefono || "—"}</dd>
          <dt>Correo</dt><dd>{empresa.correo || "—"}</dd><dt>Dirección</dt><dd>{[empresa.direccion, empresa.ciudad].filter(Boolean).join(", ") || "—"}</dd>
          <dt>Plazo de pago</dt><dd>{empresa.plazo_pago_dias != null ? `${empresa.plazo_pago_dias} días` : "—"}</dd>
          <dt>Notas</dt><dd className="pre">{empresa.notas || "—"}</dd>
          <dt>Estado</dt><dd>{empresa.activo ? "Activa" : "Inactiva"}</dd>
        </dl>
      </section>}

      {modal?.tipo === "empresa" && <EmpresaForm empresa={empresa} onClose={() => setModal(null)} onSaved={() => { setModal(null); cargar(); }} />}
      {modal?.tipo === "doc" && <DocumentoForm empresaId={id} onClose={() => setModal(null)} onSaved={(doc) => { setModal(null); ir(`/documentos/${doc.id}`); }} />}
      {modal?.tipo === "pago" && <PagoForm empresaId={id} pago={modal.data} onClose={() => setModal(null)} onSaved={() => { setModal(null); setTab("pagos"); cargar(); }} />}
      {modal?.tipo === "verPago" && <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) setModal(null); }}>
        <section className="modal wide"><div className="section-heading"><h2>Soportes del pago de {money(modal.data.valor)} — {fecha(modal.data.fecha)}</h2><button className="icon-button" onClick={() => setModal(null)}>×</button></div>
          <Soportes empresaId={id} pagoId={modal.data.id} isAdmin={isAdmin} /></section></div>}
    </>
  );
}
