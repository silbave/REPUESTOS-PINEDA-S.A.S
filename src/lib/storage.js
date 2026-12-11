import { supabase } from "../supabase";

export const BUCKET = "soportes";
export const MAX_BYTES = 10 * 1024 * 1024;
export const ACCEPT = "image/jpeg,image/png,image/webp,image/heic,image/heif,application/pdf";

function nombreSeguro(name) {
  const base = String(name || "archivo")
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Za-z0-9._-]+/g, "_")
    .slice(-80);
  return base || "archivo";
}

/**
 * Sube archivos al bucket privado y crea la fila en archivos_soporte.
 * destino: { empresa_id, documento_id?, pago_id?, descripcion? }
 * Devuelve { subidos, errores[] }
 */
export async function subirSoportes(files, destino) {
  const errores = [];
  let subidos = 0;
  for (const file of Array.from(files || [])) {
    if (file.size > MAX_BYTES) { errores.push(`${file.name}: supera 10 MB.`); continue; }
    const carpeta = destino.documento_id ? `doc-${destino.documento_id}`
      : destino.pago_id ? `pago-${destino.pago_id}` : "general";
    const ruta = `${destino.empresa_id}/${carpeta}/${Date.now()}-${Math.random().toString(36).slice(2, 7)}-${nombreSeguro(file.name)}`;
    const up = await supabase.storage.from(BUCKET).upload(ruta, file, {
      contentType: file.type || undefined, upsert: false
    });
    if (up.error) { errores.push(`${file.name}: ${up.error.message}`); continue; }
    const ins = await supabase.from("archivos_soporte").insert({
      empresa_id: destino.empresa_id,
      documento_id: destino.documento_id ?? null,
      pago_id: destino.pago_id ?? null,
      ruta_storage: ruta,
      nombre_original: file.name,
      tipo_mime: file.type || null,
      tamano_bytes: file.size,
      descripcion: destino.descripcion ?? null
    });
    if (ins.error) {
      // Si no se pudo registrar, se elimina el archivo para no dejarlo huérfano.
      await supabase.storage.from(BUCKET).remove([ruta]);
      errores.push(`${file.name}: ${ins.error.message}`);
      continue;
    }
    subidos++;
  }
  return { subidos, errores };
}

export async function urlsFirmadas(rutas, segundos = 3600) {
  if (!rutas.length) return {};
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrls(rutas, segundos);
  if (error) throw error;
  const map = {};
  for (const item of data || []) if (item.signedUrl) map[item.path] = item.signedUrl;
  return map;
}

export async function eliminarSoporte(soporte) {
  const del = await supabase.from("archivos_soporte").delete().eq("id", soporte.id);
  if (del.error) throw del.error;
  const rm = await supabase.storage.from(BUCKET).remove([soporte.ruta_storage]);
  if (rm.error) throw rm.error;
}
