import React, { useEffect, useMemo, useState } from "react";
import { supabase } from "../supabase";
import { Alert, Empty, Saldo } from "../components/ui";
import { errorMsg, money } from "../lib/format";
import { descargarCSV } from "../lib/csv";
import { traerTodo } from "../lib/traerTodo";

function primerDiaAnio() { return `${new Date().getFullYear()}-01-01`; }

export default function Reportes() {
  const [tab, setTab] = useState("edades");
  const [docs, setDocs] = useState([]);
  const [pagos, setPagos] = useState([]);
  const [cuentas, setCuentas] = useState([]);
  const [desde, setDesde] = useState(primerDiaAnio());
  const [hasta, setHasta] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    (async () => {
      try {
        const [d, c] = await Promise.all([
          traerTodo(() => supabase.from("v_documentos_saldo").select("id,empresa_id,empresa_nombre,tipo,numero,fecha,fecha_vencimiento,total,estado,saldo,dias_vencido,es_cobrable").eq("es_cobrable", true).order("id")),
          traerTodo(() => supabase.from("v_estado_cuenta_empresas").select("*").order("nombre"))
        ]);
        setDocs(d); setCuentas(c);
      } catch (e) { setError(errorMsg(e)); }
    })();
  }, []);

  useEffect(() => {
    traerTodo(() => {
      let q = supabase.from("pagos").select("id,fecha,valor,estado,empresa_id").eq("estado", "confirmado").order("id");
      if (desde) q = q.gte("fecha", desde);
      if (hasta) q = q.lte("fecha", hasta);
      return q;
    }).then(setPagos).catch(e => setError(errorMsg(e)));
  }, [desde, hasta]);

  // Cartera por edades, por empresa
  const edades = useMemo(() => {
    const m = {};
    for (const d of docs) {
      const s = Number(d.saldo); if (!(s > 0)) continue;
      const e = m[d.empresa_id] ||= { empresa: d.empresa_nombre, corriente: 0, d30: 0, d60: 0, d90: 0, mas90: 0, total: 0 };
      const dias = d.dias_vencido ?? 0;
      if (d.fecha_vencimiento && dias <= 0) e.corriente += s;
      else if (dias <= 30) e.d30 += s; else if (dias <= 60) e.d60 += s; else if (dias <= 90) e.d90 += s; else e.mas90 += s;
      e.total += s;
    }
    return Object.values(m).sort((a, b) => b.total - a.total);
  }, [docs]);
  const totEdades = edades.reduce((t, e) => { for (const k of ["corriente", "d30", "d60", "d90", "mas90", "total"]) t[k] += e[k]; return t; }, { corriente: 0, d30: 0, d60: 0, d90: 0, mas90: 0, total: 0 });

  // Facturación confirmada vs. recaudo por mes
  const meses = useMemo(() => {
    const m = {};
    const enRango = f => f && (!desde || f >= desde) && (!hasta || f <= hasta);
    for (const d of docs) if (enRango(d.fecha)) {
      const k = d.fecha.slice(0, 7); (m[k] ||= { mes: k, facturado: 0, recaudado: 0, documentos: 0 });
      m[k].facturado += Number(d.total || 0); m[k].documentos++;
    }
    for (const p of pagos) {
      const k = p.fecha.slice(0, 7); (m[k] ||= { mes: k, facturado: 0, recaudado: 0, documentos: 0 });
      m[k].recaudado += Number(p.valor);
    }
    return Object.values(m).sort((a, b) => a.mes.localeCompare(b.mes));
  }, [docs, pagos, desde, hasta]);

  return (
    <>
      <div className="page-heading">
        <div><p className="eyebrow">CONSULTAS</p><h1>Reportes</h1><p className="muted">Basados solo en documentos y pagos confirmados. Las cotizaciones no se cuentan como ventas ni deudas.</p></div>
      </div>
      <Alert>{error}</Alert>
      <div className="tabs">
        {[["edades", "Cartera por edades"], ["empresas", "Resumen por empresa"], ["meses", "Facturación y recaudo por mes"]].map(([k, l]) =>
          <button key={k} className={tab === k ? "tab active" : "tab"} onClick={() => setTab(k)}>{l}</button>)}
      </div>

      {tab === "edades" && <section className="panel">
        <div className="list-toolbar"><div><h2>Cartera por edades</h2><p className="muted">Días contados desde el vencimiento (o desde la fecha del documento si no tiene vencimiento).</p></div>
          <button className="secondary" disabled={!edades.length} onClick={() => descargarCSV("cartera_por_edades.csv", [
            { label: "Empresa", key: "empresa" }, { label: "Sin vencer", key: "corriente" }, { label: "0-30", key: "d30" },
            { label: "31-60", key: "d60" }, { label: "61-90", key: "d90" }, { label: "Más de 90", key: "mas90" }, { label: "Total", key: "total" }], edades)}>Exportar CSV</button></div>
        {!edades.length ? <Empty title="No hay cartera pendiente confirmada" /> :
          <div className="table-wrap"><table><thead><tr><th>Empresa</th><th className="num">Sin vencer</th><th className="num">0–30</th><th className="num">31–60</th><th className="num">61–90</th><th className="num">&gt; 90</th><th className="num">Total</th></tr></thead><tbody>
            {edades.map(e => <tr key={e.empresa}><td>{e.empresa}</td><td className="num">{money(e.corriente)}</td><td className="num">{money(e.d30)}</td><td className="num">{money(e.d60)}</td><td className="num">{money(e.d90)}</td><td className="num">{money(e.mas90)}</td><td className="num"><b>{money(e.total)}</b></td></tr>)}
            <tr className="total-row"><td>Total</td><td className="num">{money(totEdades.corriente)}</td><td className="num">{money(totEdades.d30)}</td><td className="num">{money(totEdades.d60)}</td><td className="num">{money(totEdades.d90)}</td><td className="num">{money(totEdades.mas90)}</td><td className="num">{money(totEdades.total)}</td></tr>
          </tbody></table></div>}
      </section>}

      {tab === "empresas" && <section className="panel">
        <div className="list-toolbar"><div><h2>Resumen por empresa</h2><p className="muted">Cuánto ha comprado (facturado confirmado), cuánto ha pagado y cuánto debe cada empresa.</p></div>
          <button className="secondary" disabled={!cuentas.length} onClick={() => descargarCSV("resumen_por_empresa.csv", [
            { label: "Empresa", key: "nombre" }, { label: "Identificación", key: "identificacion" }, { label: "Cotizado (informativo)", key: "total_cotizado" },
            { label: "Facturado confirmado", key: "total_facturado" }, { label: "Notas crédito", key: "total_notas_credito" }, { label: "Pagado confirmado", key: "total_pagado" },
            { label: "Pagos sin aplicar", key: "pagos_sin_aplicar" }, { label: "Saldo", key: "saldo" }, { label: "Pagos por verificar", key: "valor_pagos_por_verificar" }], cuentas)}>Exportar CSV</button></div>
        {!cuentas.length ? <Empty title="Sin empresas" /> :
          <div className="table-wrap"><table><thead><tr><th>Empresa</th><th className="num">Cotizado (info.)</th><th className="num">Comprado (facturado)</th><th className="num">Pagado</th><th className="num">Saldo</th><th className="num">Pagos por verificar</th></tr></thead><tbody>
            {cuentas.map(c => <tr key={c.empresa_id}><td><a href={`#/empresas/${c.empresa_id}`}>{c.nombre}</a></td><td className="num muted">{money(c.total_cotizado)}</td><td className="num">{money(Number(c.total_facturado) - Number(c.total_notas_credito))}</td>
              <td className="num">{money(c.total_pagado)}</td><td className="num"><Saldo value={c.saldo} /></td><td className="num">{money(c.valor_pagos_por_verificar)}</td></tr>)}
          </tbody></table></div>}
      </section>}

      {tab === "meses" && <section className="panel">
        <div className="filters wrap">
          <label className="inline-label">Desde<input type="date" value={desde} onChange={e => setDesde(e.target.value)} /></label>
          <label className="inline-label">Hasta<input type="date" value={hasta} onChange={e => setHasta(e.target.value)} /></label>
          <button className="secondary" disabled={!meses.length} onClick={() => descargarCSV("facturacion_recaudo_mensual.csv", [
            { label: "Mes", key: "mes" }, { label: "Documentos", key: "documentos" }, { label: "Facturado confirmado", key: "facturado" }, { label: "Recaudado confirmado", key: "recaudado" }], meses)}>Exportar CSV</button>
        </div>
        {!meses.length ? <Empty title="Sin movimientos en el rango" /> :
          <div className="table-wrap"><table><thead><tr><th>Mes</th><th className="num">Documentos</th><th className="num">Facturado confirmado</th><th className="num">Recaudado</th></tr></thead><tbody>
            {meses.map(m => <tr key={m.mes}><td>{m.mes}</td><td className="num">{m.documentos}</td><td className="num">{money(m.facturado)}</td><td className="num">{money(m.recaudado)}</td></tr>)}
          </tbody></table></div>}
      </section>}
    </>
  );
}
