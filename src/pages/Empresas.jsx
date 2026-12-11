import React, { useEffect, useMemo, useState } from "react";
import { supabase } from "../supabase";
import EmpresaForm from "../components/EmpresaForm";
import { Alert, Empty, Saldo, Stat } from "../components/ui";
import { errorMsg, fecha, money, normalizar } from "../lib/format";
import { descargarCSV } from "../lib/csv";
import { ir } from "../lib/nav";

export default function Empresas({ isAdmin }) {
  const [filas, setFilas] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");
  const [filtro, setFiltro] = useState("activas");
  const [nueva, setNueva] = useState(false);

  async function cargar() {
    setLoading(true);
    const { data, error } = await supabase.from("v_estado_cuenta_empresas").select("*").order("nombre");
    if (error) setError(errorMsg(error)); else setFilas(data || []);
    setLoading(false);
  }
  useEffect(() => { cargar(); }, []);

  const lista = useMemo(() => {
    const t = normalizar(q);
    return filas.filter(f => {
      if (filtro === "activas" && !f.activo) return false;
      if (filtro === "con_saldo" && !(Number(f.saldo) > 0)) return false;
      if (filtro === "por_verificar" && !(f.documentos_por_verificar > 0 || f.pagos_por_verificar > 0 || f.datos_por_confirmar)) return false;
      if (filtro === "inactivas" && f.activo) return false;
      return !t || normalizar(f.nombre).includes(t) || normalizar(f.identificacion).includes(t);
    });
  }, [filas, q, filtro]);

  const totales = useMemo(() => lista.reduce((a, f) => ({
    facturado: a.facturado + Number(f.total_facturado), pagado: a.pagado + Number(f.total_pagado),
    saldo: a.saldo + Math.max(Number(f.saldo), 0)
  }), { facturado: 0, pagado: 0, saldo: 0 }), [lista]);

  function exportar() {
    descargarCSV("empresas_estado_cuenta.csv", [
      { label: "Empresa", key: "nombre" }, { label: "Identificación", key: "identificacion" },
      { label: "Cotizado (informativo)", key: "total_cotizado" }, { label: "Facturado confirmado", key: "total_facturado" },
      { label: "Notas crédito", key: "total_notas_credito" }, { label: "Pagado confirmado", key: "total_pagado" },
      { label: "Saldo", key: "saldo" }, { label: "Docs por verificar", key: "documentos_por_verificar" },
      { label: "Pagos por verificar", key: "pagos_por_verificar" }, { label: "Último documento", key: "ultimo_documento" },
      { label: "Último pago", key: "ultimo_pago" }
    ], lista);
  }

  return (
    <>
      <div className="page-heading">
        <div><p className="eyebrow">CARTERA / CLIENTES</p><h1>Empresas y clientes</h1>
          <p className="muted">Empresas a las que Repuestos Pineda vende o presta servicios. Cada una con su estado de cuenta.</p></div>
        {isAdmin && <button className="primary" onClick={() => setNueva(true)}>＋ Nueva empresa</button>}
      </div>
      <Alert>{error}</Alert>
      <section className="stats-grid">
        <Stat label="Facturado confirmado (lista)" value={money(totales.facturado)} />
        <Stat label="Pagado confirmado (lista)" value={money(totales.pagado)} />
        <Stat label="Saldo por cobrar (lista)" value={money(totales.saldo)} tone={totales.saldo > 0 ? "danger" : ""} />
      </section>
      <section className="panel">
        <div className="list-toolbar">
          <div><h2>Listado</h2><p className="muted">{lista.length} empresa(s)</p></div>
          <div className="filters">
            <select value={filtro} onChange={e => setFiltro(e.target.value)}>
              <option value="activas">Activas</option><option value="con_saldo">Con saldo pendiente</option>
              <option value="por_verificar">Con datos por verificar</option><option value="inactivas">Inactivas</option><option value="todas">Todas</option>
            </select>
            <input className="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Buscar nombre o NIT..." />
            <button className="secondary" onClick={exportar} disabled={!lista.length}>Exportar CSV</button>
          </div>
        </div>
        {loading && <p className="muted">Cargando...</p>}
        {!loading && !lista.length && <Empty title="No hay empresas para mostrar">{isAdmin ? "Crea la primera empresa con el botón “Nueva empresa”." : ""}</Empty>}
        {lista.length > 0 && <div className="table-wrap"><table className="clickable"><thead><tr>
          <th>Empresa</th><th>NIT / ID</th><th className="num">Cotizado (info.)</th><th className="num">Facturado</th><th className="num">Pagado</th><th className="num">Saldo</th><th>Por verificar</th><th>Último doc.</th>
        </tr></thead><tbody>
          {lista.map(f => <tr key={f.empresa_id} onClick={() => ir(`/empresas/${f.empresa_id}`)}>
            <td><b>{f.nombre}</b>{f.datos_por_confirmar && <span className="badge warn inline">Datos por confirmar</span>}{!f.activo && <span className="badge neutral inline">Inactiva</span>}</td>
            <td>{f.identificacion || "—"}</td>
            <td className="num muted">{money(f.total_cotizado)}</td>
            <td className="num">{money(f.total_facturado)}</td>
            <td className="num">{money(f.total_pagado)}</td>
            <td className="num"><Saldo value={f.saldo} /></td>
            <td>{(f.documentos_por_verificar + f.pagos_por_verificar) > 0 ? <span className="badge warn">{f.documentos_por_verificar} doc · {f.pagos_por_verificar} pago</span> : "—"}</td>
            <td>{fecha(f.ultimo_documento)}</td>
          </tr>)}
        </tbody></table></div>}
      </section>
      {nueva && <EmpresaForm onClose={() => setNueva(false)} onSaved={e => { setNueva(false); ir(`/empresas/${e.id}`); }} />}
    </>
  );
}
