import React, { useCallback, useEffect, useState } from "react";
import { supabase } from "../supabase";
import DocumentoForm from "../components/DocumentoForm";
import PagoForm from "../components/PagoForm";
import Soportes from "../components/Soportes";
import { Alert, EstadoBadge, EstadoPagoBadge, EstadoPagoDocBadge, Stat } from "../components/ui";
import { medioLabel, tipoLabel } from "../lib/constants";
import { errorMsg, fecha, fechaHora, money, num } from "../lib/format";
import { ir } from "../lib/nav";

export default function DocumentoDetalle({ id, isAdmin }) {
  const [doc, setDoc] = useState(null);
  const [detalle, setDetalle] = useState([]);
  const [vinculados, setVinculados] = useState([]);
  const [factura, setFactura] = useState(null);
  const [aplicaciones, setAplicaciones] = useState([]);
  const [historial, setHistorial] = useState([]);
  const [error, setError] = useState("");
  const [modal, setModal] = useState(null);

  const cargar = useCallback(async () => {
    setError("");
    const d = await supabase.from("v_documentos_saldo").select("*").eq("id", id).single();
    if (d.error) { setError(errorMsg(d.error)); return; }
    setDoc(d.data);
    const [det, vin, apl, fac] = await Promise.all([
      supabase.from("detalle_documento").select("*, productos(codigo, descripcion_original)").eq("documento_id", id).order("linea"),
      supabase.from("documentos").select("id,tipo,numero,fecha,total,estado,placa").eq("factura_id", id).order("fecha"),
      supabase.from("aplicaciones_pago").select("id, valor, pagos(id, fecha, valor, medio, referencia, estado)").eq("documento_id", id),
      d.data.factura_id ? supabase.from("documentos").select("id,tipo,numero,fecha,total,estado").eq("id", d.data.factura_id).single() : Promise.resolve({ data: null })
    ]);
    setDetalle(det.data || []); setVinculados(vin.data || []); setAplicaciones(apl.data || []); setFactura(fac.data);
    if (isAdmin) {
      const h = await supabase.from("auditoria").select("id,accion,usuario_email,fecha,antes,despues")
        .eq("tabla", "documentos").eq("registro_id", id).order("fecha", { ascending: false }).limit(30);
      setHistorial(h.data || []);
    }
  }, [id, isAdmin]);

  useEffect(() => { cargar(); }, [cargar]);

  async function cambiarEstado(estado, mensaje) {
    if (!window.confirm(mensaje)) return;
    const r = await supabase.from("documentos").update({ estado }).eq("id", id);
    if (r.error) setError(errorMsg(r.error)); else cargar();
  }

  async function eliminar() {
    if (!window.confirm("¿Eliminar definitivamente este documento? Solo es posible si no tiene pagos ni soportes. Si fue un error de registro es mejor “Anular”.")) return;
    const r = await supabase.from("documentos").delete().eq("id", id);
    if (r.error) setError(errorMsg(r.error)); else ir(`/empresas/${doc.empresa_id}`);
  }

  if (!doc) return error ? <><Alert>{error}</Alert><a href="#/documentos">← Volver</a></> : <p className="muted">Cargando documento...</p>;

  const cambios = h => {
    if (h.accion !== "UPDATE" || !h.antes || !h.despues) return h.accion === "INSERT" ? "Creación" : h.accion;
    const ignorar = ["updated_at", "updated_by"];
    return Object.keys(h.despues).filter(k => !ignorar.includes(k) && JSON.stringify(h.antes[k]) !== JSON.stringify(h.despues[k]))
      .map(k => `${k}: ${h.antes[k] ?? "—"} → ${h.despues[k] ?? "—"}`).join(" · ") || "Sin cambios visibles";
  };

  return (
    <>
      <div className="page-heading">
        <div>
          <p className="eyebrow"><a href={`#/empresas/${doc.empresa_id}`}>{doc.empresa_nombre}</a> / DOCUMENTO</p>
          <h1>{tipoLabel(doc.tipo)} {doc.numero || "sin número"}</h1>
          <p className="muted">{fecha(doc.fecha)}{doc.placa ? ` · Placa ${doc.placa}` : ""}{doc.kilometraje ? ` · Km ${doc.kilometraje}` : ""}</p>
          <div className="button-row"><EstadoBadge estado={doc.estado} /><EstadoPagoDocBadge estado={doc.estado_pago} /></div>
        </div>
        {isAdmin && <div className="button-row">
          {doc.estado !== "anulada" && <button className="secondary" onClick={() => setModal("editar")}>Editar</button>}
          {doc.es_cobrable && Number(doc.saldo) > 0 && <button className="primary" onClick={() => setModal("pago")}>＋ Registrar pago</button>}
          {doc.estado !== "anulada" && <button className="secondary danger-text" onClick={() => cambiarEstado("anulada", "¿Anular / descartar este documento? Dejará de sumar en cualquier total.")}>Anular</button>}
          {doc.estado === "anulada" && <button className="secondary" onClick={() => cambiarEstado("por_verificar", "¿Reactivar el documento como “Por verificar”?")}>Reactivar</button>}
          {["por_verificar", "borrador", "anulada"].includes(doc.estado) && <button className="link-button danger-text" onClick={eliminar}>Eliminar</button>}
        </div>}
      </div>
      <Alert>{error}</Alert>
      {doc.estado === "por_verificar" && <p className="alert warnbox">Documento <b>por verificar</b>: revisa la foto, corrige los datos y cambia el estado. Mientras tanto no afecta el saldo.</p>}
      {doc.tipo === "cotizacion" && <p className="info-box">Las cotizaciones son informativas: <b>no generan deuda</b>. {doc.factura_electronica_ref && !factura && <>Tiene anotada la factura electrónica <b>#{doc.factura_electronica_ref}</b>; si ya se emitió, regístrala como documento tipo “Factura” y vincula esta cotización.</>}</p>}

      <section className="stats-grid four">
        <Stat label="Total del documento" value={money(doc.total)} hint={doc.subtotal != null ? `Subtotal ${money(doc.subtotal)} · IVA ${money(doc.iva)}` : ""} />
        <Stat label="Pagado (confirmado)" value={doc.es_cobrable ? money(doc.valor_pagado) : "—"} hint={Number(doc.valor_notas_credito) ? `Notas crédito ${money(doc.valor_notas_credito)}` : ""} />
        <Stat label="Saldo" value={doc.es_cobrable ? money(doc.saldo) : "No aplica"} tone={doc.es_cobrable && Number(doc.saldo) > 0 ? "danger" : ""} />
        <Stat label={doc.es_cobrable ? "Vencimiento" : "Soportes"} value={doc.es_cobrable ? fecha(doc.fecha_vencimiento) : doc.num_soportes}
          hint={doc.es_cobrable && doc.dias_vencido > 0 && Number(doc.saldo) > 0 ? `${doc.dias_vencido} días ${doc.fecha_vencimiento ? "vencido" : "desde la fecha"}` : ""} />
      </section>

      <div className="two-col">
        <section className="panel">
          <h2>Datos</h2>
          <dl className="ficha">
            <dt>Empresa</dt><dd><a href={`#/empresas/${doc.empresa_id}`}>{doc.empresa_nombre}</a></dd>
            <dt>Descripción</dt><dd>{doc.descripcion || "—"}</dd>
            {doc.factura_electronica_ref && <><dt>Factura electrónica anotada</dt><dd>#{doc.factura_electronica_ref} <small className="muted">(referencia escrita en el documento)</small></dd></>}
            {factura && <><dt>Vinculado a</dt><dd><a href={`#/documentos/${factura.id}`}>{tipoLabel(factura.tipo)} {factura.numero}</a> · {money(factura.total)} <EstadoBadge estado={factura.estado} /></dd></>}
            <dt>Observaciones</dt><dd className="pre">{doc.observaciones || "—"}</dd>
            <dt>Registrado</dt><dd>{fechaHora(doc.created_at)}{doc.updated_at !== doc.created_at ? ` · modificado ${fechaHora(doc.updated_at)}` : ""}</dd>
          </dl>
          {detalle.length > 0 && <>
            <h3>Renglones</h3>
            <div className="table-wrap"><table className="compact"><thead><tr><th>Cant.</th><th>Descripción</th><th>Catálogo</th><th className="num">Vr. unit.</th><th className="num">Vr. total</th></tr></thead><tbody>
              {detalle.map(l => <tr key={l.id}><td>{num(l.cantidad)}</td><td>{l.descripcion}{l.por_confirmar && <span className="badge warn inline">Por confirmar</span>}</td>
                <td>{l.productos?.codigo || "—"}</td><td className="num">{money(l.valor_unitario)}</td><td className="num">{money(l.valor_total)}</td></tr>)}
            </tbody></table></div>
          </>}
          {vinculados.length > 0 && <>
            <h3>Documentos vinculados a esta factura</h3>
            <div className="table-wrap"><table className="compact clickable"><thead><tr><th>Tipo</th><th>Número</th><th>Fecha</th><th>Placa</th><th className="num">Total</th><th>Estado</th></tr></thead><tbody>
              {vinculados.map(v => <tr key={v.id} onClick={() => ir(`/documentos/${v.id}`)}><td>{tipoLabel(v.tipo)}</td><td className="code">{v.numero}</td><td>{fecha(v.fecha)}</td><td>{v.placa || "—"}</td><td className="num">{money(v.total)}</td><td><EstadoBadge estado={v.estado} /></td></tr>)}
            </tbody></table></div>
            <p className="muted">Suma de vinculados: {money(vinculados.filter(v => v.estado !== "anulada").reduce((s, v) => s + Number(v.total || 0), 0))} (informativo; el valor que cuenta es el total de la factura).</p>
          </>}
          {aplicaciones.length > 0 && <>
            <h3>Pagos aplicados</h3>
            <div className="table-wrap"><table className="compact"><thead><tr><th>Fecha</th><th>Medio</th><th>Referencia</th><th className="num">Aplicado</th><th>Estado del pago</th></tr></thead><tbody>
              {aplicaciones.map(a => <tr key={a.id}><td>{fecha(a.pagos?.fecha)}</td><td>{medioLabel(a.pagos?.medio)}</td><td>{a.pagos?.referencia || "—"}</td><td className="num">{money(a.valor)}</td><td><EstadoPagoBadge estado={a.pagos?.estado} /></td></tr>)}
            </tbody></table></div>
          </>}
        </section>
        <section className="panel"><Soportes empresaId={doc.empresa_id} documentoId={doc.id} isAdmin={isAdmin} onChange={cargar} /></section>
      </div>

      {isAdmin && historial.length > 0 && <section className="panel">
        <h2>Historial de cambios</h2>
        <div className="table-wrap"><table className="compact"><thead><tr><th>Fecha</th><th>Usuario</th><th>Cambio</th></tr></thead><tbody>
          {historial.map(h => <tr key={h.id}><td className="nowrap">{fechaHora(h.fecha)}</td><td>{h.usuario_email || "—"}</td><td className="small-text">{cambios(h)}</td></tr>)}
        </tbody></table></div>
      </section>}

      {modal === "editar" && <DocumentoForm documento={{ ...doc, detalle }} onClose={() => setModal(null)} onSaved={() => { setModal(null); cargar(); }} />}
      {modal === "pago" && <PagoForm empresaId={doc.empresa_id} documentoId={doc.id} onClose={() => setModal(null)} onSaved={() => { setModal(null); cargar(); }} />}
    </>
  );
}
