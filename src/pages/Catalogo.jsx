import React, { useEffect, useMemo, useState } from "react";
import { supabase } from "../supabase";
import { Alert, Empty, MoneyInput, Stat } from "../components/ui";
import { errorMsg, fecha, money, normalizar, num, parseMoney } from "../lib/format";
import { descargarCSV } from "../lib/csv";
import { traerTodo } from "../lib/traerTodo";

const emptyForm = {
  codigo: "", descripcion_original: "", descripcion_estandarizada: "",
  marca: "", categoria: "", unidad_medida: "UND", referencia_fabricante: "",
  stock_minimo: "", stock_maximo: "", punto_reorden: "", iva_porcentaje: "",
  precio_venta_referencia: "", existencias_referencia: "", fecha_existencias: "",
  estado_revision: "pendiente", observaciones: "", activo: true
};

function cleanNumber(value) {
  if (value === "" || value === null || value === undefined) return null;
  const n = Number(String(value).replace(",", "."));
  return Number.isFinite(n) ? n : NaN;
}

export default function Catalogo({ isAdmin }) {
  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [query, setQuery] = useState("");
  const [filtro, setFiltro] = useState("todos");
  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState(null);
  const [showForm, setShowForm] = useState(false);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [limite, setLimite] = useState(200);

  useEffect(() => { loadProducts(); }, []);

  async function loadProducts() {
    setLoading(true); setError("");
    // Supabase entrega máximo 1000 filas por consulta: se cargan por páginas.
    try {
      setProducts(await traerTodo(() => supabase.from("productos").select("*").order("codigo", { ascending: true })));
    } catch (e) { setError(errorMsg(e)); }
    const c = await supabase.from("categorias").select("nombre").eq("activa", true).order("nombre");
    if (!c.error) setCategories(c.data ?? []);
    setLoading(false);
  }

  function startNew() {
    setEditingId(null); setForm({ ...emptyForm, estado_revision: "revisado" }); setShowForm(true);
    setError(""); setMessage("");
  }

  function startEdit(p) {
    setEditingId(p.id);
    const f = {};
    for (const k of Object.keys(emptyForm)) f[k] = p[k] ?? emptyForm[k];
    f.activo = p.activo ?? true;
    setForm(f);
    setShowForm(true); setError(""); setMessage("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function updateField(e) {
    const { name, value, type, checked } = e.target;
    setForm(current => ({ ...current, [name]: type === "checkbox" ? checked : value }));
  }

  async function saveProduct(e) {
    e.preventDefault(); setError(""); setMessage("");
    const codigo = form.codigo.trim();
    if (!codigo) { setError("El código interno es obligatorio."); return; }
    const payload = {
      codigo,
      descripcion_original: form.descripcion_original.trim() || null,
      descripcion_estandarizada: form.descripcion_estandarizada.trim() || null,
      marca: form.marca.trim() || null,
      categoria: form.categoria.trim() || null,
      unidad_medida: form.unidad_medida.trim() || "UND",
      referencia_fabricante: form.referencia_fabricante.trim() || null,
      stock_minimo: cleanNumber(form.stock_minimo),
      stock_maximo: cleanNumber(form.stock_maximo),
      punto_reorden: cleanNumber(form.punto_reorden),
      iva_porcentaje: cleanNumber(form.iva_porcentaje),
      precio_venta_referencia: parseMoney(form.precio_venta_referencia),
      existencias_referencia: cleanNumber(form.existencias_referencia),
      fecha_existencias: form.fecha_existencias || null,
      estado_revision: form.estado_revision,
      observaciones: form.observaciones.trim() || null,
      activo: Boolean(form.activo)
    };
    const numericFields = ["stock_minimo", "stock_maximo", "punto_reorden", "iva_porcentaje", "precio_venta_referencia", "existencias_referencia"];
    if (numericFields.some(k => Number.isNaN(payload[k]))) {
      setError("Revisa los campos numéricos: deben contener números válidos."); return;
    }
    if (["stock_minimo", "stock_maximo", "punto_reorden", "precio_venta_referencia"].some(k => payload[k] !== null && payload[k] < 0)) {
      setError("Los niveles de inventario y el precio no pueden ser negativos."); return;
    }
    if (payload.iva_porcentaje !== null && (payload.iva_porcentaje < 0 || payload.iva_porcentaje > 100)) {
      setError("El IVA debe estar entre 0 y 100. Confirma la tarifa con contabilidad."); return;
    }
    if (payload.stock_minimo !== null && payload.stock_maximo !== null && payload.stock_minimo > payload.stock_maximo) {
      setError("El stock mínimo no puede superar el stock máximo."); return;
    }
    if (payload.estado_revision === "revisado" && !payload.descripcion_original) {
      setError("Para marcar el producto como revisado debe tener descripción original."); return;
    }

    setLoading(true);
    const result = editingId
      ? await supabase.from("productos").update(payload).eq("id", editingId).select().single()
      : await supabase.from("productos").insert(payload).select().single();
    setLoading(false);

    if (result.error) {
      setError(result.error.code === "23505"
        ? "Ese código ya existe. No se permiten códigos internos duplicados."
        : errorMsg(result.error));
      return;
    }
    setMessage(editingId ? "Producto actualizado correctamente." : "Producto registrado correctamente.");
    setShowForm(false); setEditingId(null); setForm(emptyForm);
    await loadProducts();
  }

  const filtered = useMemo(() => {
    const q = normalizar(query);
    return products.filter(p => {
      if (filtro === "pendientes" && p.estado_revision !== "pendiente") return false;
      if (filtro === "bajo_minimo" && !(p.stock_minimo !== null && p.existencias_referencia !== null && Number(p.existencias_referencia) <= Number(p.stock_minimo))) return false;
      if (filtro === "sin_precio" && Number(p.precio_venta_referencia || 0) > 0) return false;
      if (filtro === "inactivos" && p.activo) return false;
      if (!q) return true;
      return [p.codigo, p.descripcion_original, p.descripcion_estandarizada, p.marca, p.categoria, p.referencia_fabricante]
        .some(v => normalizar(v).includes(q));
    });
  }, [products, query, filtro]);

  const stats = useMemo(() => ({
    activos: products.filter(p => p.activo).length,
    pendientes: products.filter(p => p.estado_revision === "pendiente").length,
    bajoMinimo: products.filter(p => p.stock_minimo !== null && p.existencias_referencia !== null && Number(p.existencias_referencia) <= Number(p.stock_minimo)).length
  }), [products]);

  function exportar() {
    descargarCSV("catalogo_repuestos_pineda.csv", [
      { label: "Código", key: "codigo" }, { label: "Descripción original", key: "descripcion_original" },
      { label: "Descripción estandarizada", key: "descripcion_estandarizada" }, { label: "Marca", key: "marca" },
      { label: "Categoría", key: "categoria" }, { label: "Unidad", key: "unidad_medida" },
      { label: "Ref. fabricante", key: "referencia_fabricante" }, { label: "Precio venta ref.", key: "precio_venta_referencia" },
      { label: "IVA %", key: "iva_porcentaje" }, { label: "Existencias (ref.)", key: "existencias_referencia" },
      { label: "Fecha existencias", key: "fecha_existencias" }, { label: "Stock mín.", key: "stock_minimo" },
      { label: "Stock máx.", key: "stock_maximo" }, { label: "Revisión", key: "estado_revision" },
      { label: "Activo", value: p => p.activo ? "Sí" : "No" }, { label: "Observaciones", key: "observaciones" }
    ], filtered);
  }

  return (
    <>
      <div className="page-heading">
        <div><p className="eyebrow">INVENTARIO / MAESTROS</p><h1>Catálogo e inventario</h1><p className="muted">Códigos internos, descripciones, precios de referencia y existencias según World Office.</p></div>
        {isAdmin && <div className="button-row">
          <a className="secondary button-link" href="#/catalogo/importar">Importar Excel</a>
          <button className="primary" onClick={startNew}>＋ Nuevo producto</button>
        </div>}
      </div>
      <Alert type="success">{message}</Alert>
      <Alert>{error}</Alert>

      {showForm && <section className="panel form-panel">
        <div className="section-heading"><div><h2>{editingId ? "Editar producto" : "Registrar producto"}</h2><p className="muted">El código actual de la empresa se conserva.</p></div><button className="icon-button" onClick={() => setShowForm(false)} aria-label="Cerrar">×</button></div>
        <form onSubmit={saveProduct}>
          <div className="form-grid">
            <label>Código interno *<input name="codigo" value={form.codigo} onChange={updateField} required maxLength="80" /></label>
            <label>Marca<input name="marca" value={form.marca} onChange={updateField} maxLength="120" /></label>
            <label className="span-2">Descripción original<input name="descripcion_original" value={form.descripcion_original} onChange={updateField} maxLength="500" placeholder="Tal como aparece en World Office" /></label>
            <label className="span-2">Descripción estandarizada<input name="descripcion_estandarizada" value={form.descripcion_estandarizada} onChange={updateField} maxLength="500" placeholder="Descripción normalizada para búsquedas" /></label>
            <label>Categoría<input name="categoria" list="category-options" value={form.categoria} onChange={updateField} maxLength="120" placeholder="Ej. Rodamientos" /><datalist id="category-options">{categories.map(c => <option key={c.nombre} value={c.nombre} />)}</datalist></label>
            <label>Unidad de medida<input name="unidad_medida" value={form.unidad_medida} onChange={updateField} maxLength="30" /></label>
            <label>Referencia fabricante / OEM<input name="referencia_fabricante" value={form.referencia_fabricante} onChange={updateField} maxLength="120" /></label>
            <label>IVA (%)<input name="iva_porcentaje" type="number" min="0" max="100" step="0.01" value={form.iva_porcentaje} onChange={updateField} placeholder="Pendiente de confirmar" /></label>
            <label>Precio de venta de referencia<MoneyInput name="precio_venta_referencia" value={form.precio_venta_referencia} onChange={updateField} placeholder="Precio1 de World Office" /></label>
            <label>Existencias (según World Office)<input name="existencias_referencia" type="number" step="0.001" value={form.existencias_referencia} onChange={updateField} /></label>
            <label>Fecha del dato de existencias<input name="fecha_existencias" type="date" value={form.fecha_existencias || ""} onChange={updateField} /></label>
            <label>Estado de revisión<select name="estado_revision" value={form.estado_revision} onChange={updateField}><option value="pendiente">Pendiente de revisión</option><option value="revisado">Revisado</option></select></label>
            <label>Stock mínimo<input name="stock_minimo" type="number" min="0" step="0.001" value={form.stock_minimo} onChange={updateField} /></label>
            <label>Stock máximo<input name="stock_maximo" type="number" min="0" step="0.001" value={form.stock_maximo} onChange={updateField} /></label>
            <label>Punto de reorden<input name="punto_reorden" type="number" min="0" step="0.001" value={form.punto_reorden} onChange={updateField} /></label>
            <label className="checkbox-label"><input name="activo" type="checkbox" checked={form.activo} onChange={updateField} /> Producto activo</label>
            <label className="span-2">Observaciones<textarea name="observaciones" rows="2" value={form.observaciones} onChange={updateField} /></label>
          </div>
          <div className="form-actions"><button type="button" className="secondary" onClick={() => setShowForm(false)}>Cancelar</button><button className="primary" disabled={loading}>{loading ? "Guardando..." : "Guardar producto"}</button></div>
        </form>
      </section>}

      <section className="stats-grid four">
        <Stat label="Productos cargados" value={products.length} />
        <Stat label="Activos" value={stats.activos} />
        <Stat label="Pendientes de revisión" value={stats.pendientes} tone={stats.pendientes ? "warn" : ""} />
        <Stat label="En o bajo stock mínimo" value={stats.bajoMinimo} tone={stats.bajoMinimo ? "danger" : ""} hint="Según existencias de referencia" />
      </section>

      <section className="panel">
        <div className="list-toolbar">
          <div><h2>Productos registrados</h2><p className="muted">{filtered.length} resultado(s)</p></div>
          <div className="filters">
            <select value={filtro} onChange={e => setFiltro(e.target.value)}>
              <option value="todos">Todos</option>
              <option value="pendientes">Pendientes de revisión</option>
              <option value="bajo_minimo">En o bajo stock mínimo</option>
              <option value="sin_precio">Sin precio de referencia</option>
              <option value="inactivos">Inactivos</option>
            </select>
            <input className="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Buscar código, descripción, marca..." />
            <button className="secondary" onClick={exportar} disabled={!filtered.length}>Exportar CSV</button>
          </div>
        </div>
        {loading && <p className="muted">Cargando información...</p>}
        {!loading && filtered.length === 0 && <Empty title="No hay productos para mostrar">Registra un producto, importa el Excel o cambia el criterio de búsqueda.</Empty>}
        {filtered.length > 0 && <div className="table-wrap"><table><thead><tr><th>Código</th><th>Descripción original</th><th>Marca</th><th>Categoría</th><th className="num">Precio ref.</th><th className="num">Existencias</th><th>Revisión</th><th>Estado</th><th></th></tr></thead><tbody>
          {filtered.slice(0, limite).map(p => <tr key={p.id}>
            <td className="code">{p.codigo}</td>
            <td>{p.descripcion_original || <span className="muted">Sin descripción</span>}{p.descripcion_estandarizada && <small className="block muted">{p.descripcion_estandarizada}</small>}</td>
            <td>{p.marca || "—"}</td><td>{p.categoria || "—"}</td>
            <td className="num">{money(p.precio_venta_referencia)}</td>
            <td className="num" title={p.fecha_existencias ? `Dato del ${fecha(p.fecha_existencias)}` : ""}>{num(p.existencias_referencia)}</td>
            <td><span className={p.estado_revision === "revisado" ? "badge ok" : "badge warn"}>{p.estado_revision === "revisado" ? "Revisado" : "Pendiente"}</span></td>
            <td><span className={p.activo ? "status active" : "status inactive"}>{p.activo ? "Activo" : "Inactivo"}</span></td>
            <td>{isAdmin && <button className="link-button" onClick={() => startEdit(p)}>Editar</button>}</td>
          </tr>)}
        </tbody></table></div>}
        {filtered.length > limite && <div className="center-row"><button className="secondary" onClick={() => setLimite(l => l + 300)}>Mostrar más ({filtered.length - limite} restantes)</button></div>}
      </section>
      <p className="footer-note">Las existencias son una referencia importada de World Office; esta versión no registra movimientos de inventario.</p>
    </>
  );
}
