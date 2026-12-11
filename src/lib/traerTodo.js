// Supabase devuelve como máximo 1000 filas por consulta.
// Esta función repite la consulta por páginas hasta traer todo.
// Uso: await traerTodo(() => supabase.from("tabla").select("*").eq(...))
export async function traerTodo(crearConsulta, tamano = 1000) {
  const filas = [];
  for (let desde = 0; ; desde += tamano) {
    const { data, error } = await crearConsulta().range(desde, desde + tamano - 1);
    if (error) throw error;
    filas.push(...(data || []));
    if (!data || data.length < tamano) break;
  }
  return filas;
}
