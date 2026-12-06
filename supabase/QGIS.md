# Administrar los datos del SAT desde QGIS

QGIS se conecta directo a la base de datos de Supabase (PostgreSQL con PostGIS). Los eventos, vigías,
aportes de operativos y capas de Análisis aparecen como capas: se ven, se editan y se guardan, y el SAT
muestra el cambio al instante (los Eventos se refrescan solos en la página).

Lo que **no** es en vivo: las capas fijas que viven como archivos en el repositorio (Vías, Defensoría,
INVÍAS, población, histórico…). Ver la sección 7.

---

## 1. Preparar la base de datos (una sola vez, 2 minutos)

1. Supabase > **SQL Editor** > **New query**: pegue todo [`qgis.sql`](qgis.sql) y pulse **Run**.
   Debe decir *Success*. (Se puede correr otra vez sin problema, por ejemplo después de correr
   `vigias.sql` o `analisis.sql`, para que aparezcan sus capas.)
2. **New query** otra vez, solo esta línea, con una contraseña larga inventada por usted
   (mínimo 16 caracteres, sin comillas simples):

   ```sql
   alter role qgis with password 'escriba-aqui-su-clave-larga';
   ```

   Pulse **Run** y luego borre esa consulta del SQL Editor (para que la clave no quede guardada ahí).
   Guarde la clave en su gestor de contraseñas.

> El usuario `qgis` **no** es el usuario `postgres`: solo ve y cambia las capas del esquema `qgis`
> y sus propias capas del esquema `capas`. No puede leer contraseñas, perfiles, teléfonos de SMS,
> voluntarios ni nada más. Pero dentro de sus capas ve **todo** (también eventos de práctica y vigías),
> así que la clave es solo para administradores.

## 2. Copiar los datos de conexión de Supabase

1. En el proyecto de Supabase, botón **Connect** (arriba, al lado del nombre del proyecto).
2. Pestaña **Connection String** > **Method: Session pooler** (funciona con cualquier internet;
   la "Direct connection" solo sirve en redes con IPv6).
3. Anote, de lo que muestra:
   - **host**: cópielo exacto (algo como `aws-N-región.pooler.supabase.com`; el número y la región cambian por proyecto, no lo adivine)
   - **port**: `5432`
   - **database**: `postgres`
   - **user**: allí dice `postgres.hxwntvubhxahzsfhxgav`. **Cámbielo** por
     `qgis.hxwntvubhxahzsfhxgav` (la parte de la izquierda del punto es el usuario).

## 3. Crear la conexión en QGIS

1. QGIS > menú **Capa** > **Administrador de fuentes de datos** > **PostgreSQL** > **Nueva**.
   (En inglés: *Layer > Data Source Manager > PostgreSQL > New*.)
2. Llene:

   | Campo | Valor |
   |---|---|
   | Nombre | `SAT Tolima` |
   | Servicio | (vacío) |
   | Anfitrión / Host | el host del paso 2 |
   | Puerto | `5432` |
   | Base de datos | `postgres` |
   | Modo SSL | **require** |
   | Autenticación > Básica > Usuario | `qgis.hxwntvubhxahzsfhxgav` |
   | Contraseña | la del paso 1 (marque **Almacenar**, o déjela vacía y QGIS la pide cada vez) |

3. Marque **Usar metadatos estimados de la tabla** (abre las capas más rápido).
4. Pulse **Probar conexión**: debe decir *Conexión exitosa*. Pulse **Aceptar**.

> Mejor aún: en vez de guardar la clave en texto, use **Autenticación > Configuraciones** (el candado)
> y cree una configuración "SAT qgis" de tipo Básica. Queda cifrada con la clave maestra de QGIS.

## 4. Abrir las capas

En el panel **Navegador**: **PostgreSQL** > **SAT Tolima** > esquema **qgis**. Arrastre al mapa:

| Capa | Tipo | Qué es | Se puede |
|---|---|---|---|
| `eventos` | puntos | Eventos del SAT (el punto de cada uno) | ver, mover, cambiar datos, crear, borrar* |
| `eventos_areas` | polígonos | Área dibujada o subida de cada evento | ver, cambiar, agregar, quitar |
| `vigias` | puntos | Vigías comunitarios (radio) | ver, mover, cambiar, crear, borrar |
| `operativo_aportes` | puntos | Aportes de campo de los operativos (fotos, daños, waypoints) | ver, mover, cambiar, crear, borrar* |
| `operativo_recorridos` | líneas | Recorrido del equipo en cada operativo | solo ver |
| `ubicaciones_en_vivo` | puntos | Última posición de vehículos y personas | solo ver |
| `recorridos` | líneas | Recorrido de cada vehículo por día (con km) | solo ver |
| `analisis_lugares` | puntos | Colegios, hospitales, policía… (Análisis) | ver, cambiar |
| `analisis_unidades` | polígonos | Municipios y veredas con población | ver, cambiar |
| `analisis_edificios` | puntos | Edificaciones con población estimada (muchos miles) | solo ver |

\* Un evento con fotos o videos, o un aporte con foto, no se borra desde QGIS (QGIS no puede borrar los
archivos): bórrelo en la página del SAT. QGIS muestra el mensaje y no guarda.

Las capas `vigias`, `operativo_*`, `ubicaciones_en_vivo`, `recorridos` y `analisis_*` aparecen solo si ya
corrió el archivo SQL de esa sección del SAT.

Para **actualizar** lo que ve (por ejemplo, posiciones en vivo): botón **Actualizar** de QGIS (F5), o
en la capa > Propiedades > Representación > **Actualizar la capa cada** 30 s.

## 5. Editar y guardar

1. Seleccione la capa > botón del **lápiz** (Conmutar edición).
2. - **Mover un punto**: herramienta **Vértice** (o *Mover objeto espacial*) y arrástrelo.
   - **Cambiar datos**: **Abrir tabla de atributos** (F6) y escriba en la celda, o la herramienta
     **Identificar** con el formulario.
   - **Crear uno nuevo**: **Añadir objeto de punto** y haga clic en el mapa; llene el formulario.
3. **Guardar cambios** (el disquete del lápiz). Si algo no es válido, QGIS muestra el error de la base
   de datos (en español) y no guarda nada hasta que lo corrija.

Valores que la base revisa:

- **eventos.tipo**: `inundacion`, `avenida`, `deslizamiento`, `vendaval`, `incendio`,
  `incendio_estructural`, `colapso`, `volcan`, `sismo`, `accidente`, `desaparecido`, `conflicto`, `otro`
- **eventos.estado**: `activo`, `controlado`, `cerrado`
- **eventos.fecha**: `AAAA-MM-DDTHH:MM` en hora Colombia, p. ej. `2026-12-05T14:30` (vacía al crear =
  ahora)
- **operativo_aportes.tipo**: `foto`, `fallecido`, `dano_parcial`, `dano_total`, `waypoint`
- Un evento nuevo creado en QGIS queda con "Registrado por: QGIS". Lo demás del evento (personal CR,
  vehículos, vías, fotos) se completa en la página.

Para que QGIS muestre listas desplegables en vez de texto libre: capa > **Propiedades** > **Formulario de
atributos** > campo `tipo` > **Mapa de valores** y escriba los valores de arriba (columna Valor = el
texto de la lista; Descripción = lo que quiere ver, p. ej. "Inundación").

**Áreas de un evento**: en `eventos_areas` aparecen solo los eventos que ya tienen un área. Para darle
área a uno que no tiene: **Añadir polígono**, dibújelo y en el campo `id` pegue el id del evento (cópielo
de la tabla de `eventos`). Si el área tenía líneas o puntos subidos en KML, se conservan; solo se cambian
los polígonos.

**Análisis**: la Action *Cargar datos de análisis* vuelve a llenar esas tablas desde sus fuentes; lo que
cambie a mano ahí se pierde al recargar.

## 6. Capas propias (albergues, puntos de encuentro…)

El esquema **capas** es suyo: el usuario `qgis` puede crear, cambiar y borrar tablas allí.

- **Crear una capa vacía**: Navegador > SAT Tolima > clic derecho en **capas** > **Nueva tabla…**
  (ponga un campo `nombre` y geometría Punto, SRID 4326).
- **Subir una capa que ya tiene** (Shapefile, KML, GeoPackage, Excel con coordenadas): arrástrela en el
  Navegador sobre **capas**, o **Base de datos > Administrador de BBDD > Importar capa**.

Hoy esas capas se ven en QGIS pero no en la página del SAT. Cuando quiera que una salga en el mapa del
SAT, se agrega a la página (es un cambio pequeño por capa).

## 7. Las capas fijas del repositorio (no son en vivo)

Varias capas del SAT no están en Supabase: son archivos del repositorio en GitHub que la página lee tal
cual (por ejemplo `data/vias-tolima.json`, `data/invias-red-tolima.json`, `data/analisis/*.json`, y las
alertas de la Defensoría, que están dentro de `index.html`). Casi todos los arma un programa de la
carpeta `tools/` o una GitHub Action a partir de su fuente original (OSM, INVÍAS, DANE, GHS-POP…), en
un formato comprimido propio para que la página cargue rápido; **no son GeoJSON**, así que QGIS no los
abre directo.

Para cambiar una de esas capas hay dos caminos:

1. **Corregir la fuente y volver a generar** (lo recomendado si el dato viene de OSM, INVÍAS, etc.):
   se corrige en la fuente y se vuelve a correr la Action o el programa de `tools/`.
2. **Pasarla a Supabase** (si la va a mantener usted a mano): se carga una vez en el esquema `capas`,
   se edita en QGIS como cualquier otra, y la página la lee desde Supabase en vez del archivo. Desde
   ese momento sí es en vivo. Pídalo por capa.

## 8. Quitar o pausar el acceso

En el SQL Editor:

```sql
alter role qgis nologin;                      -- pausar (nadie entra con qgis)
alter role qgis login;                        -- volver a permitir
alter role qgis with password 'otra-clave';   -- cambiar la clave
```

Para quitarlo todo (las tablas de la página no se tocan):

```sql
drop schema qgis cascade;
drop schema capas cascade;   -- solo si no quiere sus capas propias
drop owned by qgis; drop role qgis;
```

**Importante**: no agregue los esquemas `qgis` ni `capas` en Supabase > *Data API* > *Exposed schemas*.
Así la página pública no puede leerlos.

## Problemas comunes

| Mensaje | Qué hacer |
|---|---|
| `Tenant or user not found` | Casi siempre es el host: cópielo exacto del panel Connect > Session pooler. Además, el usuario debe ser `qgis.hxwntvubhxahzsfhxgav` (con el punto y el código del proyecto), y el host el del *Session pooler*. |
| `password authentication failed` | Vuelva a poner la clave con `alter role qgis with password '…'`. |
| `could not translate host name` o se queda esperando | Está usando la *Direct connection* (solo IPv6). Use el host del *Session pooler*. |
| La capa abre sin puntos | Esos registros no tienen ubicación (un evento sin punto). Véalos en la tabla de atributos. |
| `permission denied` | Esa capa es de solo lectura, o está tratando de leer una tabla fuera de `qgis`/`capas`. |
| `Tipo "…" no válido` / `Fecha "…" no válida` | Use los valores de la sección 5. |
