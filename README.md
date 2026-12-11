# Repuestos Pineda S.A.S. — Sistema de gestión (versión 0.2)

Aplicación web con React + Vite + Supabase (PostgreSQL, autenticación y Storage).
Continúa el Módulo 1 (catálogo) sin borrar nada de lo que ya existe.

## Qué incluye

| Módulo | Qué hace |
|---|---|
| **Tablero** | Total por cobrar confirmado, empresas con saldo, documentos y pagos por verificar, últimos documentos, facturas con saldo más antiguas. |
| **Empresas / Clientes** | Ficha (razón social, NIT, contacto, teléfono, correo, dirección, plazo de pago, notas). Estado de cuenta propio: cotizado (informativo), facturado, pagado y saldo. |
| **Documentos** | Cotización, factura, cuenta de cobro, remisión, recibo, nota crédito u otro. Número, fecha, vencimiento, placa, kilometraje, renglones, subtotal/IVA/total, estado, factura electrónica anotada, vínculo cotización → factura. Varias fotos/PDF por documento. |
| **Pagos y abonos** | Movimientos separados con fecha, valor, medio, referencia, estado y soporte. Se reparten entre facturas (manual o “a las más antiguas”). Lo no aplicado queda como anticipo. |
| **Reportes** | Cartera por edades, resumen por empresa (comprado / pagado / debe), facturación y recaudo por mes. Exportación a CSV (abre en Excel). |
| **Catálogo e inventario** | Lo del Módulo 1 + precio de referencia, existencias de World Office, estado de revisión, filtros (pendientes, bajo mínimo, sin precio) e **importador de Excel** con vista previa. |
| **Auditoría** | Quién creó, modificó o eliminó cada registro y cuándo (con valores antes/después). |

## Reglas de negocio (aplicadas en la base de datos, no solo en pantalla)

1. **Una cotización nunca es deuda**, aunque esté “Aceptada” o “Facturada”.
2. Solo suman a la cartera los documentos tipo **Factura** o **Cuenta de cobro** en estado **Confirmada**.
   Para confirmar se exige número, fecha, total y marcar una casilla de confirmación.
3. **“Pagada” y “Parcialmente pagada” no se marcan a mano**: se calculan con los pagos **Confirmados**.
   Un pago “Por verificar” se ve, pero no descuenta saldo.
4. Saldo de una empresa = facturas confirmadas − notas crédito confirmadas − pagos confirmados.
   Si da negativo se muestra como **saldo a favor** del cliente.
5. La base rechaza: pagos aplicados a cotizaciones, abonos que superen el saldo de una factura,
   repartir más que el valor del pago, anular una factura con pagos aplicados y bajar el total de
   una factura por debajo de lo pagado.
6. Datos dudosos: estado **Por verificar**, empresa con **Datos por confirmar**, renglones con **¿Dudoso?**.

## Seguridad

- Roles en la tabla `perfiles`: **admin** (lee y modifica todo) y **consulta** (solo lee).
- Un usuario que inicie sesión **sin** fila en `perfiles` no ve ningún dato.
- La migración asigna rol admin a los usuarios que existan **en ese momento** en Authentication
  (hoy solo el administrador). Los usuarios que se creen después no tienen acceso hasta que se les asigne rol.
- Fotos y PDF en un bucket **privado** (`soportes`, máx. 10 MB, JPG/PNG/WEBP/HEIC/PDF).
  Se ven con enlaces temporales de 1 hora.
- Nunca use la clave `service_role` o claves “secret” en el archivo `.env`.

---

## Instalación paso a paso en Windows

### Paso 0. Copia de seguridad
1. Copie la carpeta actual `D:\Videos\Repuestos_Pineda_Modulo_1_Catalogo\repuestos_pineda_modulo1`
   y péguela como `repuestos_pineda_modulo1_RESPALDO`.
2. Guarde aparte su archivo `.env` (lo necesitará).

### Paso 1. Revisar Node.js
En CMD:
```
node -v
npm -v
```
Node debe ser 18 o superior (recomendado 20 o 22 LTS). Si `node -v` falla, instale Node LTS desde nodejs.org.

### Paso 2. Copiar los archivos nuevos
1. Descomprima el ZIP entregado.
2. Copie **todo el contenido** de la carpeta `repuestos_pineda_modulo1` del ZIP sobre su carpeta del proyecto
   y acepte **reemplazar** los archivos. Su `.env` no se toca (el ZIP no trae `.env`).
3. Deben quedar estas carpetas y archivos:
```
repuestos_pineda_modulo1\
  .env                ← el suyo (no viene en el ZIP)
  .env.example
  index.html
  package.json
  vite.config.js      ← nuevo
  README.md
  docs\transcripcion_preliminar_fotos.md
  supabase\schema.sql                  ← módulo 1 (ya ejecutado)
  supabase\02_empresas_cartera.sql     ← NUEVO: ejecutar
  src\App.jsx  src\main.jsx  src\styles.css  src\supabase.js
  src\components\  src\lib\  src\pages\
```

### Paso 3. Revisar el archivo .env
```
cd /d D:\Videos\Repuestos_Pineda_Modulo_1_Catalogo\repuestos_pineda_modulo1
notepad .env
```
Debe tener **dos líneas** (la clave es la *publishable* / *anon*, nunca la *secret* ni *service_role*):
```
VITE_SUPABASE_URL=https://qkaedidkulpvhivfnyfz.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=su_clave_publicable
```
Si su `.env` usa `VITE_SUPABASE_ANON_KEY`, también funciona: el nuevo `src/supabase.js` acepta
cualquiera de los dos nombres. Deje **solo uno** para evitar confusiones.

### Paso 4. Ejecutar la migración en Supabase
1. Verifique en **Authentication > Users** que solo exista el usuario administrador
   (todos los usuarios que existan al ejecutar el script quedarán como admin).
2. Abra **SQL Editor > New query**.
3. Abra `supabase\02_empresas_cartera.sql` con el Bloc de notas, copie **todo** y péguelo.
4. Pulse **Run**. Debe aparecer `Success. No rows returned`.
   Si sale un aviso de “destructive operation”, es por las líneas `drop policy if exists`
   (reemplazan las políticas antiguas del catálogo); confirme.
5. Compruebe en **Table Editor** las tablas nuevas: `perfiles`, `empresas`, `documentos`,
   `detalle_documento`, `pagos`, `aplicaciones_pago`, `archivos_soporte`, `auditoria`.
6. En **Table Editor > perfiles** debe haber una fila con su usuario y rol `admin`.
7. En **Storage** debe aparecer el bucket `soportes` marcado como privado.

El script se puede volver a ejecutar sin perder datos.

### Paso 5. Instalar la nueva dependencia y arrancar
```
cd /d D:\Videos\Repuestos_Pineda_Modulo_1_Catalogo\repuestos_pineda_modulo1
npm install
npm run dev
```
- `npm install` agrega `read-excel-file` (lector de Excel para el importador).
- Si npm pide aprobar scripts de instalación, apruebe solo `esbuild` como la vez anterior.
- Abra la dirección que muestre Vite (por ejemplo `http://localhost:5174/`).
- Si estaba abierta, recargue con **Ctrl+F5**.

### Paso 6. Prueba rápida
1. Inicie sesión → debe ver el **Tablero** y en la parte superior “Administrador”.
2. **Empresas / Clientes > ＋ Nueva empresa** → cree la empresa de las fotos
   (marque “Datos por confirmar” si no tiene el NIT).
3. Dentro de la empresa: **＋ Documento** → tipo Cotización, número 19503, fecha, placa,
   adjunte la foto `IMG_3066.jpeg`, estado “Por verificar” → Guardar.
4. Verifique que el saldo de la empresa sigue en $0 (una cotización no es deuda).

### Paso 7. Importar el inventario (cuando esté listo)
1. **Catálogo e inventario > Importar Excel**.
2. Seleccione `Inventario_base_Repuestos_Pineda_revision.xlsx`, hoja `Catalogo_revision`.
3. Indique la fecha a la que corresponden las existencias y pulse **Analizar**.
4. Revise la vista previa. Con el archivo actual se esperan **479 nuevos** y **7 rechazados**
   (ESPARRAGO ×3, LIQUIDO PARA FRENOS DOT 4 COFRE ×2 y DOT 3 COFRE ×2, por código repetido).
   Descargue el CSV de rechazados y decida cuál registro es el correcto.
5. Marque “Revisé la vista previa…” e **Importar ahora**.

Cómo se importa: código = columna “Codigo Producto” (se conserva tal cual); descripción vacía se deja
vacía; Precio1 = precio de referencia (0 se deja vacío); IVA 0,19 → 19 %; “Und.” → UND; máximo 0 con
mínimo mayor que 0 se deja vacío (en World Office significa “no definido”). Todo queda **Pendiente de revisión**.

### Paso 8. Publicar (opcional)
```
npm run build
```
Genera la carpeta `dist`. (En la versión anterior `build` no compilaba; ya está corregido.)
En el hosting (Vercel, Netlify, etc.) configure las mismas dos variables del `.env`.

---

## Agregar un empleado con permiso de solo consulta
1. Supabase > **Authentication > Users > Add user** (correo y contraseña).
2. Copie el **UID** del usuario creado.
3. SQL Editor:
```sql
insert into public.perfiles (user_id, nombre, rol) values ('PEGUE-AQUI-EL-UID', 'Nombre del empleado', 'consulta');
```
Para retirar el acceso: `update public.perfiles set activo = false where user_id = '...';`

## Problemas frecuentes
| Mensaje | Solución |
|---|---|
| “La base de datos todavía no tiene la migración 02” | Ejecute el Paso 4. |
| “Usuario sin perfil” | Agregue la fila en `perfiles` (ver arriba). |
| “Conecta la base de datos” | Revise nombres y valores en `.env` y reinicie `npm run dev`. |
| “Tu usuario no tiene permiso para esta operación” | El usuario tiene rol `consulta`. |
| Las fotos no suben | Verifique que exista el bucket `soportes` y que el archivo pese menos de 10 MB. |
| Fotos HEIC del iPhone no se ven en miniatura | Se guardan bien; ábralas con “Abrir”, o configure el iPhone en Cámara > Formatos > “Más compatible”. |

## Límites de esta versión
- No emite facturas ni modifica World Office (sistema oficial).
- Las existencias son una referencia importada; aún no hay kardex (entradas/salidas).
- Los totales de cotizaciones son informativos.
- Antes de usarlo como registro oficial: respaldos (plan de Supabase), pruebas con datos reales y revisión contable.
