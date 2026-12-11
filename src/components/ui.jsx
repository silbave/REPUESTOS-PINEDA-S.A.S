import React, { useEffect } from "react";
import { ESTADOS, ESTADOS_PAGO, ESTADOS_PAGO_DOC } from "../lib/constants";
import { money, parseMoney } from "../lib/format";

export function Modal({ title, subtitle, onClose, children, wide }) {
  useEffect(() => {
    const onKey = e => { if (e.key === "Escape") onClose?.(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose?.(); }}>
      <section className={wide ? "modal wide" : "modal"} role="dialog" aria-modal="true">
        <div className="section-heading">
          <div><h2>{title}</h2>{subtitle && <p className="muted">{subtitle}</p>}</div>
          <button className="icon-button" onClick={onClose} aria-label="Cerrar">×</button>
        </div>
        {children}
      </section>
    </div>
  );
}

export function Alert({ type = "error", children }) {
  if (!children) return null;
  return <p className={`alert ${type}`}>{children}</p>;
}

export function Stat({ label, value, hint, tone }) {
  return (
    <div className={`stat-card ${tone || ""}`}>
      <span className="muted">{label}</span>
      <strong>{value}</strong>
      {hint && <small className="muted">{hint}</small>}
    </div>
  );
}

export function EstadoBadge({ estado }) {
  const e = ESTADOS[estado] || { label: estado, cls: "neutral" };
  return <span className={`badge ${e.cls}`}>{e.label}</span>;
}

export function EstadoPagoDocBadge({ estado }) {
  const e = ESTADOS_PAGO_DOC[estado] || { label: estado, cls: "neutral" };
  return <span className={`badge ${e.cls}`}>{e.label}</span>;
}

export function EstadoPagoBadge({ estado }) {
  const e = ESTADOS_PAGO[estado] || { label: estado, cls: "neutral" };
  return <span className={`badge ${e.cls}`}>{e.label}</span>;
}

/** Campo de dinero que acepta "985.600" y muestra el valor interpretado. */
export function MoneyInput({ value, onChange, name, placeholder, required, disabled }) {
  const parsed = parseMoney(value);
  return (
    <>
      <input
        name={name} value={value ?? ""} inputMode="decimal" placeholder={placeholder || "Ej. 985.600"}
        onChange={onChange} required={required} disabled={disabled}
        className={Number.isNaN(parsed) ? "invalid" : ""}
      />
      {value !== "" && value !== null && value !== undefined && (
        <small className={Number.isNaN(parsed) ? "field-hint bad" : "field-hint"}>
          {Number.isNaN(parsed) ? "Valor no válido" : money(parsed)}
        </small>
      )}
    </>
  );
}

export function Empty({ title, children }) {
  return <div className="empty"><strong>{title}</strong>{children && <p className="muted">{children}</p>}</div>;
}

export function Saldo({ value }) {
  const n = Number(value || 0);
  if (n < 0) return <span className="saldo favor">{money(-n)} a favor</span>;
  if (n === 0) return <span className="saldo cero">{money(0)}</span>;
  return <span className="saldo debe">{money(n)}</span>;
}
