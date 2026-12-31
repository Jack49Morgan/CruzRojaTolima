# Incidentes compartidos con Supabase

Con esto, un incidente registrado en el teléfono aparece en el computador (y al revés), y cualquiera
del equipo puede agregarle actualizaciones mientras está en curso. Supabase es gratis para este uso
(500 MB de datos, 1 GB de fotos y videos, máximo 50 MB por archivo) y no pide tarjeta.

## 1. Crear el proyecto (5 minutos)

1. Entre a <https://supabase.com>, pulse **Start your project** y entre con su cuenta de GitHub.
2. **New project**: nombre `sat-tolima`, una contraseña de base de datos (guárdela, no se usa en la página),
   región **East US (North Virginia)** o **São Paulo**, plan **Free**.
3. Espere a que diga que el proyecto está listo.

## 2. Crear las tablas

1. Menú izquierdo **SQL Editor** > **New query**.
2. Pegue todo el contenido de [`schema.sql`](schema.sql) y pulse **Run**. Debe decir *Success*.

## 3. Crear las cuentas del equipo

1. **Authentication** > **Sign In / Providers**: desactive **Allow new users to sign up**
   (así nadie más puede crearse una cuenta).
2. **Authentication** > **Users** > **Add user** > **Create new user**: correo y contraseña de cada persona,
   con **Auto Confirm User** marcado. Empiece por la suya.
3. **Authentication** > **URL Configuration** (para que funcionen los enlaces de "restablecer contraseña"):
   - **Site URL**: `https://jack49morgan.github.io/CruzRojaTolima/` (no `http://localhost:3000`).
   - **Redirect URLs** > **Add URL**: `https://jack49morgan.github.io/CruzRojaTolima/**`
   Los enlaces del correo llegan a `clave.html`, que pide la contraseña nueva. Cualquiera puede pedir el
   enlace con **¿Olvidó su contraseña?** debajo del botón Entrar, o desde `clave.html`.

## 4. Pasar los datos de conexión

**Project Settings** > **API** (o **Data API**): copie

- **Project URL** (algo como `https://abcdxyz.supabase.co`)
- la clave **Publishable** (`sb_publishable_…`) o, en proyectos antiguos, la **anon public** (`eyJ…`)

y péguelas en `INC_CONFIG` al comienzo de `incstore.js`. Esa clave es pública por diseño: sin una
cuenta del equipo no permite leer ni escribir nada.

La acción **Mantener activo Supabase** lee una fila dos veces por semana para que Supabase no pause
el proyecto por inactividad.

# Alertas de lluvia al celular

El botón **🔔 Activar alertas** del tablero suscribe el celular. Cada 15 minutos la acción
**Alertas de lluvia** suma la lluvia de cada estación del IDEAM (24 h y 72 h) y, cuando una supera el
umbral de [`data/umbrales-lluvia.json`](../data/umbrales-lluvia.json), envía una notificación a todos
los celulares suscritos. Avisa una vez; vuelve a avisar solo si la lluvia baja del 90 % del umbral y
lo supera otra vez.

Para activarlo (una sola vez):

1. **Supabase** > **SQL Editor** > **New query**: pegue [`alertas.sql`](alertas.sql) y pulse **Run**.
2. **Supabase** > **Project Settings** > **API Keys**: copie la clave secreta **service_role**
   (o una **Secret key** `sb_secret_…`). Nunca la ponga en la página.
3. **GitHub** > repositorio > **Settings** > **Secrets and variables** > **Actions** > **New repository secret**,
   tres veces: `SUPABASE_SERVICE_ROLE_KEY` (la clave del paso 2), `VAPID_PUBLIC_KEY` y `VAPID_PRIVATE_KEY`.
   La llave pública VAPID es la misma que está en `alertas.js`; si cambia el par de llaves, cambie
   también esa línea y todos los celulares deberán activar las alertas de nuevo.

4. **Alertas enviadas a mano** (botón **📣 Enviar alerta** del tablero y de cada evento, solo con sesión iniciada):
   **Supabase** > **Edge Functions** > **Deploy a new function** > **Via Editor**. Nombre: `enviar-alerta`.
   Borre el ejemplo, pegue todo [`functions/enviar-alerta/index.ts`](functions/enviar-alerta/index.ts) y pulse **Deploy**.
   Luego **Edge Functions** > **Secrets**: agregue `VAPID_PUBLIC_KEY` y `VAPID_PRIVATE_KEY` (los mismos valores del paso 3).

Para cambiar los umbrales, edite `data/umbrales-lluvia.json` en GitHub (por municipio o por estación).
Para probar la entrega: **Actions** > **Alertas de lluvia** > **Run workflow**, marque *prueba*.

# Ubicación en vivo del equipo y de los vehículos

Solo el equipo con sesión iniciada ve en el mapa la capa **Equipo y vehículos en vivo**: una marca por persona y
un carro con su número (Móvil 20, Móvil 42…) por vehículo, con la hora en que se vio por última vez ("hace 40 min").
Las marcas se desvanecen pasados 10 minutos sin posición y quedan grises pasada una hora. Cada posición lleva la hora
en que el GPS la tomó, así que lo que se envía después de estar sin señal queda en su sitio del recorrido.
Solo se guardan las últimas 24 horas.

## Activarlo (una sola vez)

1. **Supabase** > **SQL Editor** > **New query**: pegue [`ubicaciones.sql`](ubicaciones.sql) y pulse **Run**.
2. **Edge Functions** > **Deploy a new function** > **Via Editor**. Nombre: `ubicacion`. Borre el ejemplo, pegue todo
   [`functions/ubicacion/index.ts`](functions/ubicacion/index.ts) y pulse **Deploy**.
3. Abra la función `ubicacion` > **Details** (o **Settings**) y **desactive "Enforce JWT verification"**
   (también llamado *Verify JWT*). Las aplicaciones de GPS no pueden enviar el token de Supabase; la función revisa
   en su lugar la clave de cada dispositivo.

## Personas

El botón **📍 Compartir mi ubicación** se quitó del tablero (2026-11-26). Para seguir a alguien, use OwnTracks con un
QR de vehículo o con una clave de `nuevo_dispositivo(..., 'persona')`.

## Vehículos con código QR (lo más fácil)

Con sesión iniciada, el botón **🚑 Vehículos** del tablero:

- **✏ Editar** (arriba a la derecha, solo administradores): muestra Agregar, el tipo y Eliminar. Para ser administrador, una vez
  en el SQL Editor: `insert into public.admins (user_id) select id from auth.users where email = 'su-correo' on conflict do nothing;`
  La lista inicial de vehículos se crea con `supabase/vehiculos-iniciales.sql` (se puede correr más de una vez).
- **＋ Agregar**: crea el vehículo (por ejemplo `Móvil 20 - Ibagué`) y muestra su **código QR**. Use **🖨 Imprimir** y péguelo en el vehículo.
- El conductor escanea el QR con la cámara del celular (iPhone o Android, con OwnTracks instalado), toca
  **Conectar** y acepta. El celular queda enviando como ese vehículo, en modo Move.
- **Solo la primera vez en cada celular**: en OwnTracks abra Settings (iPhone) o Preferences (Android) > **Remote Control**
  y active **Allow external configuration**. Sin eso OwnTracks responde *"URI or file configuration not allowed"*.
  El panel Mi vehículo también muestra la URL (**Configurar a mano** > **Copiar URL**) para pegarla en modo HTTP.
- **Cambiar de vehículo**: el conductor escanea el QR del otro vehículo. El celular pasa a enviar como ese.
- **Mi vehículo**: el QR abre el tablero con el panel **🚑 Mi vehículo** arriba (mivehiculo.js): **Conectar a OwnTracks**
  (rojo; verde al conectar), **Pausar** / **Reiniciar** y **Terminar recorrido**. El celular recuerda el último vehículo
  escaneado, así que el panel aparece siempre al abrir el tablero otra vez (▾ Ocultar lo esconde solo hasta cerrar la página).
  En iPhone, el tablero instalado en la pantalla de inicio tiene su propia memoria y el QR de la cámara abre Safari: dentro de
  esa app, con sesión, use **🚑 Vehículos > Código QR > 📲 Usar este celular**.
  Los QR viejos (owntracks.html) llevan al mismo panel.
  El botón se pone verde (**✓ Conectado a OwnTracks**) solo cuando el tablero recibió una ubicación de ese vehículo en los
  últimos 15 minutos (lo pregunta cada 30 s con `?clave=…&estado=1`). Si se tocó Conectar pero no llega nada, queda naranja
  (**⏳ Esperando ubicación**) con los pasos para revisar OwnTracks. Requiere la versión actual de la función `ubicacion`.
- **📋 Predeberes** (corra [`predeberes.sql`](predeberes.sql)): en el panel Mi vehículo, el conductor toca **Hacer los predeberes
  de hoy**. Las preguntas son las del formulario de Google que se usaba (Cumple / No cumple, fugas, concepto operacional,
  novedades). Todo empieza en Cumple. El conductor sale de 👤 Mi perfil si tiene sesión (si no, lo escribe una vez y queda en
  el celular), y la placa, el móvil y el kilometraje salen del tablero. En **🚑 Vehículos** los coordinadores descargan los
  predeberes en el **informe en Excel** (📊 Kilómetros e informe en Excel): resumen, km por semana y una hoja
  por vehículo con cada predeberes (cumple / no cumple), las novedades con su hora y las fotos.
- **📷 Fotos de los predeberes** (corra [`predeberes-fotos.sql`](predeberes-fotos.sql) después de `predeberes.sql`): al marcar
  No cumple, o en las novedades, el conductor toca **Tomar foto** y usa la cámara del celular. Se suben al guardar, a la carpeta
  privada `predeberes` (solo los coordinadores las ven). El informe en Excel las muestra en la ficha de cada vehículo.
- **Ficha del vehículo** (✏ Editar > 📋 Ficha, solo coordinadores = `public.admins`): placa, SOAT vigente hasta,
  tecnomecánica vigente hasta, último cambio de aceite y kilometraje a mano. Cuando faltan 2 semanas o ya venció (aceite: cada
  3 meses) aparece un aviso arriba en el tablero, en la lista de vehículos y en el panel Mi vehículo. Poner el kilometraje a
  mano (antes "Odómetro" en el mapa) ahora es solo para coordinadores. La placa también llega al Calendario y al Reporte de salida.
- **🗑 Eliminar**: borra el vehículo (pide confirmación); su QR deja de servir. Sus km de días pasados siguen en el informe semanal.
- Vehículos creados antes con `nuevo_dispositivo()` no tienen la clave guardada: el panel ofrece darles una clave
  nueva para hacer su QR (el celular que usaba la clave anterior debe escanear el QR nuevo).

Cualquiera del equipo con sesión puede ver los QR; con la clave solo se pueden enviar posiciones de ese vehículo.

## Vehículos: una clave por cada uno (a mano)

En **SQL Editor** cree el dispositivo; la clave se muestra **una sola vez** (cópiela):

```sql
select * from nuevo_dispositivo('Móvil 20');
```

El número del nombre (20) se ve sobre el ícono del carro. El nombre se puede cambiar después desde el mapa
(**Cambiar nombre** en la ventana del vehículo). Para desactivar uno:
`update dispositivos set activo = false where nombre = 'Móvil 20';`

### Pausa, fin del día e informe semanal de km

- **Tipo**: al agregar un vehículo elija 🚙 Camioneta, 🛻 Pickup, 🚑 Ambulancia o 🚲 Bicicleta (cambia el ícono del mapa; se puede cambiar después).
- **⏸ Pausar / ▶ Reanudar** (página del QR o ventana del vehículo en el mapa): el vehículo queda fijo donde está
  (por ejemplo, en el almuerzo) y no sigue al celular; el día no se cierra.
- **🅿 Terminar recorrido** (página del QR): tóquelo al dejar el vehículo, por ejemplo en el garaje. El vehículo sale
  del mapa y aparece en 🚑 Vehículos como **Recorrido terminado**, con la hora y la dirección, aunque el conductor se vaya con el celular; OwnTracks pasa a modo silencioso y los km del día quedan
  guardados. Al día siguiente, escanee el QR y toque **Conectar**.
- **🗺 Historial de recorridos** (panel 🚑 Vehículos): elija el vehículo y las fechas y toque **Ver en el mapa**; desde ahí se
  exporta en GPX, KML o CSV. Los recorridos de vehículos se guardan **90 días** (cámbielo en `recorrido_dias()` en
  `ubicaciones.sql`); los de personas, 24 h. Unos 170 bytes por punto: 10 vehículos × 8 h diarias ≈ 150 MB en 90 días
  (el plan gratis de Supabase da 500 MB de base de datos).
- **📊 Kilómetros por semana** (panel 🚑 Vehículos): elija la semana o las fechas y toque **⬇ Descargar para Excel**.
  Los km de cada día se guardan sin límite de tiempo (las posiciones, solo 24 h).

### Exportar el recorrido

En la ventana de un vehículo o persona, **Recorrido 24 h · exportar** dibuja el recorrido y muestra arriba del mapa
**GPX** (aplicaciones de GPS), **KML** (Google Earth) y **CSV** (Excel: hora, latitud, longitud, velocidad, km acumulados).
Solo se guardan las últimas 24 horas: exporte antes si necesita conservar un recorrido.

### Kilometraje

La ventana de cada vehículo muestra los **km de hoy** y el **odómetro**. Se suman con cada posición y se guardan
aunque las posiciones se borren a las 24 h. Se ignora el temblor del GPS (menos de 30 m) y los saltos imposibles
(más de 180 km/h). Para que coincida con el vehículo, toque **Odómetro** y escriba la lectura del tablero del carro;
desde ahí se le suma lo recorrido. Si el rastreador envía el odómetro del vehículo (OBD, por Traccar), se usa ese.
Lo que el celular no registra (apagado, sin GPS) no se cuenta: corrija con **Odómetro** cuando haga falta.

La dirección para todos los vehículos es:

    https://hxwntvubhxahzsfhxgav.supabase.co/functions/v1/ubicacion?clave=LA_CLAVE

### OwnTracks en iPhone (celular que va en el vehículo)

1. Abra OwnTracks y acepte la ubicación **Siempre** (Ajustes del iPhone > OwnTracks > Ubicación > **Siempre**,
   con **Ubicación exacta** activada).
2. En OwnTracks toque **ⓘ** (arriba a la izquierda) > **Settings**.
3. **Mode**: `HTTP`.
4. **URL**: la dirección de arriba con la clave de ese vehículo.
5. **Authentication**: apagado (la clave ya va en la dirección). **TrackerID**: el número del móvil, por ejemplo `20`.
6. Vuelva al mapa y toque el botón de seguimiento (arriba a la derecha) hasta que quede en **Move**
   (envía seguido, gasta más batería; para el vehículo, déjelo cargando) o **Significant** (ahorra batería,
   envía cada ~500 m o 5 min).
7. Toque la flecha **⇧** (publicar) para enviar la primera posición ya. En el tablero, con sesión iniciada, aparece el carro.

Sin señal, OwnTracks guarda las posiciones y las envía al recuperarla, cada una con su hora.

### OwnTracks en Android

Preferencias > **Conexión**: Modo **HTTP**, **Host** = la dirección de arriba. Identificación: el número del móvil.
En **Avanzado** desactive la optimización de batería para OwnTracks.

### Traccar Client (Android o iPhone)

**Server URL**: `https://hxwntvubhxahzsfhxgav.supabase.co/functions/v1/ubicacion`
**Device identifier**: la clave del vehículo. **Frequency**: 30 segundos. Active **Offline buffering**.

### Rastreadores GPS de hardware (SinoTrack, Concox, Teltonika…)

Hablan protocolos propios por TCP, así que necesitan un servidor Traccar (gratis, en un servidor propio o
traccar.org) que les reenvíe las posiciones. Cree una clave de tipo servidor:

```sql
select * from nuevo_dispositivo('Servidor Traccar', 'servidor');
```

y en `traccar.xml` del servidor agregue:

```xml
<entry key='forward.enable'>true</entry>
<entry key='forward.json'>true</entry>
<entry key='forward.url'>https://hxwntvubhxahzsfhxgav.supabase.co/functions/v1/ubicacion?clave=LA_CLAVE</entry>
```

Cada rastreador aparece con el nombre que tenga en Traccar (cámbielo desde el mapa si quiere otro).

# Alertas por SMS (Inalambria Express)

Las personas se inscriben en **sms.html** (nombre, celular, municipio y autorización de datos, Ley 1581 de 2012)
y se dan de baja en la misma página. En la ventana **📣 Enviar alerta** el equipo elige notificación, SMS o ambos.

1. **Supabase** > **SQL Editor**: pegue [`sms.sql`](sms.sql) y pulse **Run**.
2. **Inalambria** (https://app.inalambria.express): haga la primera recarga (la API se habilita después de ella),
   luego menú **API** > cree una llave (puede ponerle un tope de gasto) y cópiela.
3. **Supabase** > **Edge Functions** > **Deploy a new function** > **Via Editor**, nombre `enviar-sms`:
   pegue [`functions/enviar-sms/index.ts`](functions/enviar-sms/index.ts) y pulse **Deploy**.
4. **Edge Functions** > **Secrets**: agregue `INALAMBRIA_API_KEY` con la llave del paso 2.
5. Pruebe en **📣 Enviar alerta** > marque **SMS** > escriba su número en "Probar con un número" > **Enviar prueba**.

Inalambria no recibe respuestas (no hay palabra SALIR): la baja se hace en sms.html. El estado de cada envío
se ve con "Ver estado de entrega" y, número por número, en Inalambria > Historial de envíos.

# Modelos 3D de dron en los eventos

En la página de cada evento, la sección **🧊 Modelos 3D del dron** deja subir el modelo del vuelo
(GLB, OBJ con texturas, PLY, LAS/LAZ o un ZIP) y abrirlo en el visor `modelo3d.html`, donde el equipo
lo gira, mide distancias, alturas y áreas, pone notas y corta por altura. Las marcas quedan guardadas
en el evento y se ven en vivo en los demás celulares. Como las fotos, es solo para cuentas del equipo.

Para activarlo (una sola vez): **SQL Editor** > **New query**, pegue [`modelos3d.sql`](modelos3d.sql) y pulse **Run**.

En el plan gratis cada archivo puede pesar hasta 50 MB. Los GLB (ODM, DJI Terra) se optimizan al subirlos
(texturas de máximo 2048 px): el modelo de prueba de 51,6 MB quedó en 13 MB (texturas de máximo 2048 px).
# Mapas para compartir con el logo de Cruz Roja

Solo quien inició sesión puede crear un mapa con el logo y el nombre de Cruz Roja. El tablero registra la huella del enlace
y el mapa muestra el logo solo si la encuentra; un enlace hecho o modificado sin sesión sale sin logo.

1. **Supabase** > **SQL Editor** > **New query**: pegue [`mapas.sql`](mapas.sql) y pulse **Run**.
2. Cree un mapa nuevo con **🗺️ Mapa para compartir**. Los enlaces creados antes de este cambio se ven sin logo: créelos de nuevo.

## Compartir un modelo 3D y medir volumen

Corra también [`modelos3d-compartir.sql`](modelos3d-compartir.sql) (una vez). Con eso, en el visor:

- **🔗** crea un enlace al modelo que se abre sin cuenta, en **solo lectura** (vence en 1, 7 o 30 días, o nunca; se puede quitar).
  Quien lo abre ve el modelo y las marcas del equipo; puede medir, pero nada se guarda. Solo las cuentas del equipo editan.
- **📦 Volumen** mide como WebODM: marque el contorno sobre el suelo, pulse **Terminar** (o clic derecho) y aparecen área,
  perímetro, **corte** (sobre la base), **relleno** (bajo la base, negativo) y **volumen** (corte + relleno). La **superficie
  base** sale de los puntos marcados y se cambia ahí mismo: Triangulada (la inicial), Plano, Promedio, Personalizada, Más alta
  o Más baja. Además hay dos que WebODM no tiene: **Suelo de afuera** (para edificios, aunque se toque el techo) y **Otro modelo
  3D del evento** (antes y después). El corte se ve en rojo, el relleno en azul y la base en gris; **⬇ GeoJSON** guarda la medida.
  La herramienta de Planificación (sobre un DSM o DTM) mide igual. Las seis bases están en `volumen-base.js`.

# Archivo de mapas y vista previa del enlace

Los mapas creados con **🗺️ Mapa para compartir** se guardan en **📁 Mapas guardados**. Cada uno tiene un enlace corto
(`…/m/<id>/`) que siempre abre la última versión guardada: si quien lo creó o un administrador lo edita, el enlace ya
enviado muestra los cambios. Al compartir ese enlace, WhatsApp y otras aplicaciones muestran el título y una miniatura.

1. **Supabase** > **SQL Editor**: pegue [`archivo-mapas.sql`](archivo-mapas.sql) y pulse **Run** (requiere `ubicaciones.sql` y `mapas.sql`).
2. **GitHub** > el repositorio > **Settings** > **Pages** > **Source: GitHub Actions** (si aún dice "Deploy from a branch").
3. **GitHub** > **Settings** > **Secrets and variables** > **Actions** > **New repository secret**:
   `SUPABASE_SERVICE_ROLE_KEY` = la llave *service_role* (Supabase > Project Settings > API Keys). Con ella el sitio
   publica la página de vista previa de cada mapa; sin ella los enlaces cortos funcionan igual, pero sin título ni miniatura.
4. Opcional, para que la vista previa salga en 1–2 minutos (si no, tarda hasta unos 15):
   cree en GitHub un token *fine-grained* solo para este repositorio con **Contents: Read and write**, guárdelo en
   Supabase > **Edge Functions** > **Secrets** como `GITHUB_TOKEN_MAPAS` y despliegue la función:
   `supabase functions deploy publicar-mapa`.

# Revisar la lluvia cada 10 minutos (Supabase Cron)

GitHub atrasa muchas horas las acciones programadas, así que la revisión de la lluvia corre dentro de Supabase cada 10 minutos
(función `alertas-lluvia`). La acción de GitHub "Alertas de lluvia" queda como respaldo y para la prueba.

1. **Edge Functions** > **Deploy a new function** > **Via Editor**. Nombre `alertas-lluvia`. Borre el ejemplo, pegue
   [`functions/alertas-lluvia/index.ts`](functions/alertas-lluvia/index.ts) y pulse **Deploy function**.
2. En la función, **Details** (o **Settings**): apague **Verify JWT with legacy secret** (o "Enforce JWT verification") y guarde.
   Usa las llaves VAPID que ya están en **Edge Functions** > **Secrets**.
3. Pegue [`cron-lluvia-supabase.sql`](cron-lluvia-supabase.sql) en **SQL Editor** y pulse **Run**. Esto también borra la tarea anterior con token de GitHub.
4. A los 15 minutos, en la función > **Logs** deben verse corridas cada 10 minutos ("IDEAM: datos hasta …").
Para cambiar los umbrales siga editando `data/umbrales-lluvia.json` en GitHub: la función lo lee de ahí.

## Calendario: salidas y reporte de salida (correo)
1. SQL Editor: correr `calendario-salidas.sql` (columnas `tipo` y `reporte`; el reporte con documentos y RH solo lo ve el equipo con sesión).
2. Correo de envío: en una cuenta de Gmail (por ejemplo la de socorro) activar la verificación en 2 pasos y crear una **contraseña de aplicación** (myaccount.google.com/apppasswords).
3. Edge Functions > Secrets: `SMTP_USER` = ese Gmail, `SMTP_PASS` = la contraseña de aplicación (opcional `SMTP_FROM_NAME`).
4. Edge Functions > Deploy a new function > nombre `enviar-reporte`, pegar `functions/enviar-reporte/index.ts`, dejar **Verify JWT activado**.
El correo llega a la dirección con la que la persona inició sesión, con el PDF adjunto.

## QGIS: administrar los datos desde el escritorio
1. SQL Editor: correr [`qgis.sql`](qgis.sql) (usuario `qgis` y capas del esquema `qgis`).
2. SQL Editor, aparte: `alter role qgis with password '…';` con una clave larga; luego borre esa consulta.
3. Seguir la guía [`QGIS.md`](QGIS.md) (conexión por *Session pooler*, usuario `qgis.<ref del proyecto>`, SSL require).

## 🌬 Viento en el terreno (WindNinja) para incendios forestales
1. SQL Editor: correr [`viento-terreno.sql`](viento-terreno.sql) (tabla `viento_terreno`). Si ya lo había corrido, córralo otra vez: da permisos a la clave `service_role` (la que usa el Action; sin ellos los pedidos se quedan "En cola") y quita el vínculo con la tabla de eventos.
2. Nada más es obligatorio: el GitHub Action **Viento en el terreno (WindNinja)** usa el secreto `SUPABASE_SERVICE_ROLE_KEY` que ya existe y revisa los pedidos cada 10 minutos (GitHub a veces se demora unos minutos más).
3. Opcional, para que arranque al instante: en GitHub cree un token *fine-grained* (Settings > Developer settings > Fine-grained tokens) con acceso solo al repositorio CruzRojaTolima y el permiso **Actions: Read and write**. En Supabase > Edge Functions > Secrets agregue `GITHUB_TOKEN_VIENTO` = ese token, y luego Deploy a new function > nombre `viento-terreno`, pegar `functions/viento-terreno/index.ts`, **Verify JWT activado**.
4. Opcional, otro DEM (p. ej. ALOS 12,5 m): súbalo como GeoTIFF (ojalá COG) a una Release del repositorio y en GitHub > Settings > Secrets and variables > Actions > **Variables** cree `VIENTO_DEM_URL` = `/vsicurl/` + el enlace del archivo. Vacía = el modelo del IGAC donde el municipio lo tiene, GEM-15 de Google en el resto y Copernicus GLO-30 donde GEM-15 no tiene datos (lo mismo que usa el sitio, `data/relieve/`).
Uso: en **Planificación de operativo**, botón **🔥** del mapa (o Capas > *Análisis del terreno*) > *Calcular ahora*: se calcula para el centro del mapa. Cada capa (viento, riesgo, pendiente, orientación al sol, combustible) se prende por separado. Mientras se use (pedido en las últimas 24 h) se recalcula cada 3 h con el pronóstico nuevo. El botón **3D** (edificios y relieve) está en el mismo mapa y en Análisis espacial.


## ⛰️ Deslizamientos por lluvia (TRIGRS, USGS)
1. SQL Editor: correr [`deslizamiento-trigrs.sql`](deslizamiento-trigrs.sql) (tabla `deslizamiento_trigrs`, con los permisos de la clave `service_role` que usa el Action).
2. Nada más es obligatorio: el GitHub Action **Deslizamientos por lluvia (TRIGRS)** usa el secreto `SUPABASE_SERVICE_ROLE_KEY` que ya existe, compila TRIGRS la primera vez y revisa los pedidos cada 10 minutos.
3. Opcional, para que arranque al instante: si ya tiene la función `viento-terreno` con `GITHUB_TOKEN_VIENTO`, vuelva a desplegarla con el `functions/viento-terreno/index.ts` nuevo (ahora también arranca TRIGRS). Usa el mismo token y el mismo DEM opcional (`VIENTO_DEM_URL`).
Uso: en **Planificación de operativo**, botón **⛰️** del mapa (o Capas > *Análisis del terreno*) > *Calcular ahora*: se calcula para el centro del mapa (2×2 a 10×10 km). Capas por separado: factor de seguridad, probabilidad de falla, pendiente, profundidad del suelo y tipo de suelo, para 72 h antes (sin la lluvia reciente), ahora, +24, +48 y +72 h. Mientras se use (pedido en las últimas 24 h) se recalcula cada 6 h con el pronóstico nuevo. Es orientativo: el suelo no está medido en campo.
## 🏠 Alturas de edificaciones corregidas (vista 3D)
1. SQL Editor: correr [`edif-alturas.sql`](edif-alturas.sql) (tabla `edif_alturas`).
Uso: en la vista 3D de Planificación toque una edificación > *Corregir la altura* (pisos o metros) > Guardar. Todos la ven; solo el equipo con sesión corrige.

## 🎨 Botón ↻ Actualizar datos (Visualización de datos)
Sin este paso el botón muestra el enlace a GitHub para pulsar *Run workflow*. Para que arranque desde la página:
1. Si todavía no existe el secreto `GITHUB_TOKEN_VIENTO`, créelo como dice el paso 3 de 🌬 Viento en el terreno (es el mismo token).
2. **Edge Functions** > **Deploy a new function** > **Via Editor**. Nombre `actualizar-datos`, pegue [`functions/actualizar-datos/index.ts`](functions/actualizar-datos/index.ts), **Verify JWT activado**, y **Deploy function**.

## 🔗 Pegar enlace (Monitoreo de incendios y Registrar evento)

Trae el texto, el autor, la fecha y las fotos de una publicación de X, Facebook, Instagram o de una noticia, y la agrega a un incendio con su fuente y el enlace. Las fotos se copian a un bucket **público** (`enlaces`) para que no se pierdan si borran la publicación.

1. SQL Editor: correr [`enlaces.sql`](enlaces.sql) (crea el bucket público `enlaces`).
2. Edge Functions > Deploy a new function > nombre `enlace-publicacion`, pegar `functions/enlace-publicacion/index.ts`, **Verify JWT activado**. No necesita secretos.

En **Registrar evento** (`incidente.html`) usa la misma función: llena la actualización o el evento nuevo para revisarlo antes de guardar, y las fotos quedan como adjuntos **privados** del evento (la copia pública se borra).

Facebook e Instagram a veces solo dejan leer la primera foto y parte del texto (lo que muestran en la vista previa de WhatsApp).

## 📍 Reportar (voluntarios)
1. SQL Editor: correr [`reportar.sql`](reportar.sql) (tablas `reportes`, `reportes_config`, bucket privado `reportes`). Hasta entonces el botón y la capa no aparecen.
Uso: el voluntario abre `reportar.html` y busca y elige su nombre y entra con su **número de voluntario** (campo *carné* en 👥 Voluntarios); el celular queda adentro. Solo entran las personas activas que tengan ese número. Quien tiene la sesión del tablero abierta entra de una vez, sin número. Quitarle Activo a alguien lo saca de una vez. El reporte sale 6 horas en el tablero y luego queda en 🗄️ Archivo. Las opciones (si el nombre, la foto y el comentario son públicos, cuántas horas) se cambian con las líneas que están al comienzo del archivo SQL.
