import React, { Suspense, lazy, useEffect, useState } from "react";
import { supabase, supabaseConfigured } from "./supabase";
import Tablero from "./pages/Tablero";
import Catalogo from "./pages/Catalogo";
import Empresas from "./pages/Empresas";
import EmpresaDetalle from "./pages/EmpresaDetalle";
import Documentos from "./pages/Documentos";
import DocumentoDetalle from "./pages/DocumentoDetalle";
import Pagos from "./pages/Pagos";
import Reportes from "./pages/Reportes";
import Auditoria from "./pages/Auditoria";
import { ir } from "./lib/nav";

// El importador usa la librería de Excel; se carga solo cuando se abre.
const ImportarInventario = lazy(() => import("./pages/ImportarInventario"));

// Navegación simple por "#/ruta" (no requiere librerías adicionales).
function leerRuta() {
  const sinConsulta = window.location.hash.split("?")[0];
  const partes = sinConsulta.replace(/^#\/?/, "").split("/").filter(Boolean);
  return { pagina: partes[0] || "tablero", id: partes[1] || null, clave: window.location.hash };
}

const MENU = [
  { key: "tablero", label: "Tablero" },
  { key: "empresas", label: "Empresas / Clientes" },
  { key: "documentos", label: "Documentos" },
  { key: "pagos", label: "Pagos y abonos" },
  { key: "reportes", label: "Reportes" },
  { key: "catalogo", label: "Catálogo e inventario" },
  { key: "auditoria", label: "Auditoría", admin: true }
];

export default function App() {
  const [session, setSession] = useState(null);
  const [authReady, setAuthReady] = useState(false);
  const [rol, setRol] = useState(undefined); // undefined = cargando, null = sin perfil
  const [rolError, setRolError] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [ruta, setRuta] = useState(leerRuta());
  const [menuAbierto, setMenuAbierto] = useState(false);

  useEffect(() => {
    const onHash = () => { setRuta(leerRuta()); setMenuAbierto(false); window.scrollTo(0, 0); };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  useEffect(() => {
    if (!supabaseConfigured) { setAuthReady(true); return; }
    supabase.auth.getSession().then(({ data, error }) => {
      if (error) setError(error.message);
      setSession(data?.session ?? null);
      setAuthReady(true);
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, next) => setSession(next));
    return () => listener.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!session) { setRol(undefined); return; }
    setRolError("");
    supabase.rpc("rol_actual").then(({ data, error }) => {
      if (error) {
        setRolError(/rol_actual|function|schema cache/i.test(error.message)
          ? "La base de datos todavía no tiene la migración 02. Ejecuta supabase/02_empresas_cartera.sql en el SQL Editor."
          : error.message);
        setRol(null);
      } else setRol(data ?? null);
    });
  }, [session]);

  async function signIn(e) {
    e.preventDefault(); setError(""); setLoading(true);
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) setError("No fue posible iniciar sesión. Verifica el correo y la contraseña.");
    setLoading(false);
  }

  async function signOut() {
    await supabase.auth.signOut();
    ir("/tablero");
  }

  if (!supabaseConfigured) return <SetupNotice />;
  if (!authReady) return <main className="center"><p>Comprobando acceso...</p></main>;

  if (!session) return (
    <main className="login-wrap">
      <form className="login-card" onSubmit={signIn}>
        <div className="brand-mark">RP</div>
        <p className="eyebrow">REPUESTOS PINEDA S.A.S.</p>
        <h1>Acceso al sistema</h1>
        <p className="muted">Ingresa con el usuario administrador autorizado.</p>
        <label>Correo electrónico<input type="email" value={email} onChange={e => setEmail(e.target.value)} required autoComplete="username" /></label>
        <label>Contraseña<input type="password" value={password} onChange={e => setPassword(e.target.value)} required autoComplete="current-password" /></label>
        {error && <p className="alert error">{error}</p>}
        <button className="primary full" disabled={loading}>{loading ? "Ingresando..." : "Iniciar sesión"}</button>
        <p className="tiny muted">El registro público está deshabilitado. El administrador se crea desde el panel seguro de Supabase.</p>
      </form>
    </main>
  );

  if (rol === undefined) return <main className="center"><p>Cargando permisos...</p></main>;

  if (!rol) return (
    <main className="setup-wrap">
      <section className="login-card">
        <div className="brand-mark">RP</div>
        <p className="eyebrow">ACCESO PENDIENTE</p>
        <h1>Usuario sin perfil</h1>
        <p>{rolError || "Tu usuario inició sesión, pero todavía no tiene un rol asignado (admin o consulta). Pide al administrador que lo agregue en la tabla perfiles."}</p>
        <p className="tiny muted">{session.user.email}</p>
        <button className="secondary full" onClick={signOut}>Cerrar sesión</button>
      </section>
    </main>
  );

  const isAdmin = rol === "admin";
  const props = { isAdmin, session };
  let pagina;
  switch (ruta.pagina) {
    case "empresas": pagina = ruta.id ? <EmpresaDetalle id={ruta.id} {...props} /> : <Empresas {...props} />; break;
    case "documentos": pagina = ruta.id ? <DocumentoDetalle id={ruta.id} {...props} /> : <Documentos {...props} />; break;
    case "pagos": pagina = <Pagos {...props} />; break;
    case "reportes": pagina = <Reportes {...props} />; break;
    case "catalogo": pagina = ruta.id === "importar" && isAdmin ? <ImportarInventario {...props} /> : <Catalogo {...props} />; break;
    case "auditoria": pagina = isAdmin ? <Auditoria {...props} /> : <Tablero {...props} />; break;
    default: pagina = <Tablero {...props} />;
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <button className="menu-toggle" onClick={() => setMenuAbierto(v => !v)} aria-label="Menú">☰</button>
          <div className="brand-mark small">RP</div>
          <div><strong>REPUESTOS PINEDA</strong><small>Gestión empresarial</small></div>
        </div>
        <div className="top-actions">
          <span className="user-label">{session.user.email} · {isAdmin ? "Administrador" : "Consulta"}</span>
          <button className="secondary" onClick={signOut}>Cerrar sesión</button>
        </div>
      </header>
      <nav className={menuAbierto ? "mainnav open" : "mainnav"}>
        {MENU.filter(m => !m.admin || isAdmin).map(m => (
          <a key={m.key} href={`#/${m.key}`} className={ruta.pagina === m.key ? "active" : ""}>{m.label}</a>
        ))}
      </nav>
      <main className="content">
        <Suspense fallback={<p className="muted">Cargando...</p>}><React.Fragment key={ruta.clave}>{pagina}</React.Fragment></Suspense>
        <p className="footer-note">Sistema auxiliar. World Office sigue siendo el sistema oficial contable y de facturación electrónica; esta aplicación no emite facturas ni modifica World Office.</p>
      </main>
    </div>
  );
}

function SetupNotice() {
  return <main className="setup-wrap"><section className="login-card"><div className="brand-mark">RP</div><p className="eyebrow">CONFIGURACIÓN INICIAL</p><h1>Conecta la base de datos</h1><p>Falta configurar las variables de Supabase. Sigue el archivo README incluido en este proyecto y copia la URL y la clave pública del proyecto en el archivo <code>.env</code>.</p><p className="tiny muted">Nunca pongas la clave service_role en el navegador ni la compartas por chat.</p></section></main>;
}
