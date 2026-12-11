import React, { useEffect, useState } from "react";
import { supabase } from "../supabase";
import { Alert, Empty } from "../components/ui";
import { errorMsg, fechaHora } from "../lib/format";

const TABLAS = ["empresas", "documentos", "detalle_documento", "pagos", "aplicaciones_pago", "archivos_soporte", "productos", "perfiles"];
const ACCIONES = { INSERT: "Creó", UPDATE: "Modificó", DELETE: "Eliminó" };

function resumen(h) {
  if (h.accion === "INSERT") {
    const d = h.despues || {};
    return d.nombre || d.numero || d.codigo || d.nombre_original || (d.valor ? `valor ${d.valor}` : "");
  }
  if (h.accion === "DELETE") {
    const a = h.antes || {};
    return a.nombre || a.numero || a.codigo || a.nombre_original || (a.valor ? `valor ${a.valor}` : "");
  }
  const ignorar = ["updated_at", "updated_by"];
  return Object.keys(h.despues || {}).filter(k => !ignorar.includes(k) && JSON.stringify(h.antes?.[k]) !== JSON.stringify(h.despues?.[k]))
    .map(k => `${k}: ${h.antes?.[k] ?? "—"} → ${h.despues?.[k] ?? "—"}`).join(" · ");
}

export default function Auditoria() {
  const [tabla, setTabla] = useState("");
  const [filas, setFilas] = useState([]);
  const [error, setError] = useState("");
  const [limite, setLimite] = useState(200);

  useEffect(() => {
    let q = supabase.from("auditoria").select("*").order("fecha", { ascending: false }).limit(limite);
    if (tabla) q = q.eq("tabla", tabla);
    q.then(({ data, error }) => { if (error) setError(errorMsg(error)); else setFilas(data || []); });
  }, [tabla, limite]);

  const enlace = h => h.tabla === "empresas" ? `#/empresas/${h.registro_id}` : h.tabla === "documentos" && h.accion !== "DELETE" ? `#/documentos/${h.registro_id}` : null;

  return (
    <>
      <div className="page-heading">
        <div><p className="eyebrow">CONTROL</p><h1>Auditoría</h1><p className="muted">Quién creó, modificó o eliminó cada registro y cuándo. Solo visible para administradores.</p></div>
      </div>
      <Alert>{error}</Alert>
      <section className="panel">
        <div className="filters">
          <select value={tabla} onChange={e => setTabla(e.target.value)}><option value="">Todas las tablas</option>{TABLAS.map(t => <option key={t} value={t}>{t}</option>)}</select>
        </div>
        {!filas.length ? <Empty title="Sin registros de auditoría" /> :
          <div className="table-wrap"><table className="compact"><thead><tr><th>Fecha</th><th>Usuario</th><th>Acción</th><th>Tabla</th><th>Detalle</th></tr></thead><tbody>
            {filas.map(h => <tr key={h.id}>
              <td className="nowrap">{fechaHora(h.fecha)}</td><td>{h.usuario_email || "Sistema / SQL"}</td><td>{ACCIONES[h.accion] || h.accion}</td>
              <td>{enlace(h) ? <a href={enlace(h)}>{h.tabla}</a> : h.tabla}</td><td className="small-text">{resumen(h)}</td>
            </tr>)}
          </tbody></table></div>}
        {filas.length === limite && <div className="center-row"><button className="secondary" onClick={() => setLimite(l => l + 300)}>Cargar más</button></div>}
      </section>
    </>
  );
}
