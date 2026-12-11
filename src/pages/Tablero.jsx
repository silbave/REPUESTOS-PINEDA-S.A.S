import React, { useEffect, useState } from "react";
import { supabase } from "../supabase";
import { Alert, Empty, EstadoBadge, Saldo, Stat } from "../components/ui";
import { tipoLabel } from "../lib/constants";
import { errorMsg, fecha, fechaHora, money } from "../lib/format";
import { ir } from "../lib/nav";

export default function Tablero() {
  const [cuentas, setCuentas] = useState([]);
  const [ultimos, setUltimos] = useState([]);
  const [vencidos, setVencidos] = useState([]);
  const [productos, setProductos] = useState({ total: 0, pendientes: 0 });
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      const [c, u, v, p, pp] = await Promise.all([
        supabase.from("v_estado_cuenta_empresas").select("*"),
        supabase.from("v_documentos_saldo").select("id,empresa_id,empresa_nombre,tipo,numero,fecha,total,estado,num_soportes,created_at").order("created_at", { ascending: false }).limit(10),
        supabase.from("v_documentos_saldo").select("id,empresa_nombre,tipo,numero,fecha,fecha_vencimiento,saldo,dias_vencido").gt("saldo", 0).order("dias_vencido", { ascending: false }).limit(10),
        supabase.from("productos").select("id", { count: "exact", head: true }),
        supabase.from("productos").select("id", { count: "exact", head: true }).eq("estado_revision", "pendiente")
      ]);
      const err = c.error || u.error || v.error;
      if (err) setError(errorMsg(err));
      setCuentas(c.data || []); setUltimos(u.data || []); setVencidos(v.data || []);
      setProductos({ total: p.count || 0, pendientes: pp.count || 0 });
      setLoading(false);
    })();
  }, []);

  const porCobrar = cuentas.reduce((s, c) => s + Math.max(Number(c.saldo), 0), 0);
  const conSaldo = cuentas.filter(c => Number(c.saldo) > 0).sort((a, b) => b.saldo - a.saldo);
  const docsPorVerificar = cuentas.reduce((s, c) => s + c.documentos_por_verificar, 0);
  const pagosPorVerificar = cuentas.reduce((s, c) => s + c.pagos_por_verificar, 0);
  const valorPagosPorVerificar = cuentas.reduce((s, c) => s + Number(c.valor_pagos_por_verificar), 0);
  const cotizadoAbierto = cuentas.reduce((s, c) => s + c.cotizaciones_abiertas, 0);

  return (
    <>
      <div className="page-heading">
        <div><p className="eyebrow">RESUMEN</p><h1>Tablero</h1><p className="muted">Cartera confirmada, pendientes de revisión y últimos movimientos.</p></div>
      </div>
      <Alert>{error}</Alert>
      {loading ? <p className="muted">Cargando...</p> : <>
        <section className="stats-grid four">
          <Stat label="Total por cobrar confirmado" value={money(porCobrar)} tone={porCobrar > 0 ? "danger" : "ok"} hint="Facturas confirmadas menos pagos confirmados" />
          <Stat label="Empresas con saldo" value={conSaldo.length} hint={`de ${cuentas.length} empresa(s)`} />
          <Stat label="Documentos por verificar" value={<a href="#/documentos?estado=por_verificar">{docsPorVerificar}</a>} tone={docsPorVerificar ? "warn" : ""} hint="No afectan saldos hasta confirmarse" />
          <Stat label="Pagos por verificar" value={money(valorPagosPorVerificar)} tone={pagosPorVerificar ? "warn" : ""} hint={`${pagosPorVerificar} pago(s) · aún no descuentan`} />
        </section>
        <section className="stats-grid">
          <Stat label="Cotizaciones abiertas" value={cotizadoAbierto} hint="Borrador / enviada / aceptada — no son deuda" />
          <Stat label="Productos en catálogo" value={productos.total} />
          <Stat label="Productos pendientes de revisión" value={<a href="#/catalogo">{productos.pendientes}</a>} tone={productos.pendientes ? "warn" : ""} />
        </section>

        <div className="two-col">
          <section className="panel">
            <h2>Empresas con mayor saldo</h2>
            {!conSaldo.length ? <Empty title="No hay saldos pendientes confirmados" /> :
              <div className="table-wrap"><table className="compact clickable"><thead><tr><th>Empresa</th><th className="num">Facturado</th><th className="num">Pagado</th><th className="num">Saldo</th></tr></thead><tbody>
                {conSaldo.slice(0, 10).map(c => <tr key={c.empresa_id} onClick={() => ir(`/empresas/${c.empresa_id}`)}><td>{c.nombre}</td><td className="num">{money(c.total_facturado)}</td><td className="num">{money(c.total_pagado)}</td><td className="num"><Saldo value={c.saldo} /></td></tr>)}
              </tbody></table></div>}
          </section>
          <section className="panel">
            <h2>Documentos con saldo más antiguos</h2>
            {!vencidos.length ? <Empty title="Sin documentos con saldo" /> :
              <div className="table-wrap"><table className="compact clickable"><thead><tr><th>Empresa</th><th>Documento</th><th>Vence</th><th>Días</th><th className="num">Saldo</th></tr></thead><tbody>
                {vencidos.map(d => <tr key={d.id} onClick={() => ir(`/documentos/${d.id}`)}><td>{d.empresa_nombre}</td><td>{tipoLabel(d.tipo)} {d.numero}</td><td>{fecha(d.fecha_vencimiento || d.fecha)}</td>
                  <td className={d.dias_vencido > 30 ? "warn-text" : ""}>{d.dias_vencido > 0 ? d.dias_vencido : "Al día"}</td><td className="num">{money(d.saldo)}</td></tr>)}
              </tbody></table></div>}
          </section>
        </div>

        <section className="panel">
          <h2>Últimos documentos cargados</h2>
          {!ultimos.length ? <Empty title="Todavía no hay documentos">Empieza creando una empresa y registrando sus cotizaciones o facturas con las fotos.</Empty> :
            <div className="table-wrap"><table className="compact clickable"><thead><tr><th>Registrado</th><th>Empresa</th><th>Documento</th><th>Fecha doc.</th><th className="num">Total</th><th>Estado</th><th>Fotos</th></tr></thead><tbody>
              {ultimos.map(d => <tr key={d.id} onClick={() => ir(`/documentos/${d.id}`)}><td>{fechaHora(d.created_at)}</td><td>{d.empresa_nombre}</td><td>{tipoLabel(d.tipo)} {d.numero || "s/n"}</td>
                <td>{fecha(d.fecha)}</td><td className="num">{money(d.total)}</td><td><EstadoBadge estado={d.estado} /></td><td>{d.num_soportes || "—"}</td></tr>)}
            </tbody></table></div>}
        </section>
      </>}
    </>
  );
}
