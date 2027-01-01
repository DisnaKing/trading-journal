# Trading Journal

Diario de trading de escritorio para Windows. Todo se guarda en tu ordenador:
no hay servidor ni cuenta. Hace falta internet solo para buscar e instalar
actualizaciones.

## Qué hace

- **Resumen (home)** — resultado total en dinero y en porcentaje, balance
  actual, acierto, factor de beneficio, racha y máxima caída. Debajo, el
  calendario mensual con cada día en verde o rojo según su resultado, con el
  importe y el porcentaje de la jornada, más una columna de totales por semana.
  Completan la pantalla la curva de capital, el detalle del día que selecciones
  y el desglose por símbolo.
- **Operaciones** — todas tus entradas con buscador y filtros por resultado,
  estrategia y fechas. Un clic abre el detalle (capturas grandes, checklist,
  notas, riesgo y R) y el lápiz sigue sirviendo para editar. Cada operación
  guarda precios, tamaño, comisiones, stop, riesgo, múltiplo de R, MAE/MFE
  anotados a mano, sesión, estrategia, etiquetas del setup, errores,
  emoción antes y después, una nota de ejecución de 1 a 5, texto libre y
  capturas. También puedes anotar setups vistos y no tomados, y exportar
  las operaciones a CSV.
- **Estadísticas** — rendimiento por símbolo, estrategia, sesión, día de la
  semana, hora de entrada, etiqueta, dirección, duración y mes, con factor
  de beneficio, esperanza y R media en cada grupo. Incluye el coste de cada
  error, el análisis de MAE/MFE y los setups no tomados por estrategia.
- **Cuentas** — tantas como quieras, cada una con su broker, moneda, capital
  inicial, color y una estrategia por defecto. En cada operación puedes elegir
  otra estrategia. Las de fondeo llevan objetivo, pérdida diaria, pérdida
  máxima estática o trailing y días mínimos; esos límites aparecen también
  en la jornada de hoy. Puedes ver una cuenta sola o todas juntas.
- **Estrategias** — cada estrategia son sus pasos de ejecución y sus límites de
  riesgo. Los pasos aparecen como checklist al guardar cada operación y algunos
  pueden marcarse como críticos. Los límites (riesgo máximo por operación,
  objetivo mínimo en R, operaciones al día, pérdida máxima diaria y cuántas
  pérdidas seguidas antes de parar) no se marcan a mano: se comprueban solos.
- **Jornada de hoy**, en el resumen — resultado del día, operaciones, pérdidas
  seguidas y cercanía a los límites diarios. Al guardar una operación que los
  incumple se pide confirmación.
- **Instrumentos** — catálogo editable con el valor por punto o pip y el tick
  (NQ 20 $/punto, MNQ 2, ES 50, MES 5, pares de forex por lote y XAUUSD). El
  resultado, el riesgo y las R usan ese multiplicador.
- **Importar CSV** — vista previa, mapeo manual y presets de TradingView Paper
  Trading: historial de órdenes (solo Filled) y listado de operaciones
  (Entry/Exit por Trade number). El historial de balance cuadra el PnL en EUR.
  El forex de esas exportaciones viene en unidades y se pasa a lotes del catálogo.
- **Disciplina**, en el resumen — qué porcentaje de tu plan sigues de verdad.
  Muestra la media del seguimiento de todas tus operaciones, el porcentaje de
  límites de riesgo respetados, una nota global, qué pasos te saltas más a
  menudo y cuánto dinero has hecho siguiendo el plan frente a saltándotelo.
- **Backtesting** — sesiones independientes, con su hipótesis, instrumento,
  temporalidad, periodo y capital de partida. Sus operaciones viven aparte y no
  tocan el resultado de tus cuentas reales. Cada sesión tiene su propia curva,
  sus estadísticas y un espacio para las conclusiones.
- **Diario** — entradas con bloques: títulos, texto, imágenes con pie de foto,
  checklists, citas, separadores y operaciones enlazadas. Cada entrada del
  día lleva la checklist previa a la sesión (editable en Ajustes). Arrastra
  capturas o pégalas con `Ctrl+V` en cualquier punto. Hay plantillas para
  la revisión diaria, la semanal, el plan de trading y el análisis de un error.

## Cómo se usa

```bash
npm install
```

Durante el desarrollo, con recarga en caliente:

```bash
npm run dev
```

Para abrirla como aplicación normal:

```bash
npm start
```

Para generar el instalador de Windows (queda en `release/`):

```bash
npm run dist
```

Otros comandos: `npm run typecheck` revisa los tipos, `npm test` lanza las
pruebas y `npm run icon` regenera el icono. En GitHub Actions se ejecutan
el typecheck y las pruebas en cada push y pull request, y en Windows se
comprueba que el instalador NSIS se genera con `latest.yml` y `.blockmap`.

## Actualizaciones

La aplicación instalada busca sola una versión nueva al arrancar y cada
pocas horas. Si hay una, la descarga en segundo plano y pregunta:
**Reiniciar y actualizar** o **Más tarde**. Nunca se reinicia sin que lo
confirmes. En **Ajustes** ves la versión instalada y puedes pulsar
**Buscar actualizaciones**.

Los instaladores se publican como GitHub Release en este mismo repositorio,
[DisnaKing/trading-journal](https://github.com/DisnaKing/trading-journal).
La aplicación lee de ahí `latest.yml`, el `.exe` y el `.blockmap`. No lleva
ningún token de GitHub: por eso el repositorio tiene que ser público.

Tus datos siguen en `%APPDATA%\Trading Journal`. Ni la actualización ni la
desinstalación los borran (`deleteAppDataOnUninstall` está desactivado).
La descarga temporal va a `%LOCALAPPDATA%`, no a esa carpeta.

### Puesta en marcha (una sola vez)

Haz público el repositorio `DisnaKing/trading-journal`. Mientras sea
privado, la aplicación instalada no puede leer las releases (no lleva
token) y el workflow de publicación se detiene y lo dice.

No hace falta ningún secreto extra: GitHub Actions publica con el
`GITHUB_TOKEN` del propio workflow.

### Publicar una versión nueva

Cualquiera de estos dos caminos dispara el workflow **Release** en
`windows-latest`: typecheck, pruebas, instalador NSIS y GitHub Release
en este repositorio.

- Sube la `version` de `package.json` en `main` (por ejemplo de `1.2.0` a
  `1.3.0`) y haz push. El workflow crea la etiqueta `v1.3.0` y publica.
- O crea y sube la etiqueta a mano, con la misma versión que `package.json`:

```bash
git tag v1.2.0
git push origin v1.2.0
```

Si esa versión ya está publicada con `latest.yml`, el instalador y el
`.blockmap`, no se vuelve a subir. El workflow crea un borrador de la
GitHub Release una sola vez, sube los ficheros y solo entonces la publica,
para que no aparezcan dos releases con la misma etiqueta ni una release
pública a medias. Si una publicación se corta, al relanzar el workflow se
reutiliza ese borrador. Si cambias la versión y además empujas la
etiqueta, solo se genera un instalador.

La primera release hay que instalarla a mano (las copias anteriores no
tienen actualizador). A partir de esa, las siguientes llegan solas.

Si el workflow falla después de crear la etiqueta, corrige el problema y
vuelve a lanzar el job fallido, o borra la release incompleta y vuelve a
empujar la etiqueta.

## Atajos

- `Ctrl+N` — registrar una operación
- `Ctrl+V` — pegar una captura en el diario o en el formulario de operación
- `Esc` — cerrar la ventana emergente que tengas abierta

## Dónde están tus datos

En `%APPDATA%\Trading Journal`:

- `data.json` — cuentas, estrategias, operaciones, backtests y entradas del diario
- `media/` — las imágenes que pegas o arrastras, copiadas a disco
- `config.json` — ajustes de esta instalación (por ahora, la carpeta de la segunda copia). No viaja al exportar ni al importar
- `copia-externa.json` y `rescate-pendiente.json` — pequeñas notas internas (fecha de la última copia externa; avisos de recuperación pendientes). Se pueden borrar sin perder datos
- `backups/` — las copias automáticas:
  - `data-FECHA.json`: cómo estaban los datos **antes del primer guardado del día**. Si borras algo por error, aquí
    está lo de antes.
  - `data-FECHA-ultima.json`: lo **último guardado** ese día.
  - `media/`: copia de todas las capturas. Las capturas nunca se borran de aquí automáticamente.
  - Se conservan los 15 días más recientes. Estos ficheros no rotan y no se borran nunca:
    - `corrupto-*.json`: un `data.json` dañado que se apartó.
    - `antes-de-importar-*.json`: el estado previo a cada importación.
    - `rescate-FECHA-HORA.json`: si al arrancar `data.json` está dañado o falta, la copia `-ultima` de ese día (lo
      último bueno) se copia aquí antes de que el primer guardado la sustituya por la base vacía. También se hace en
      la segunda copia. El aviso de la aplicación señala este fichero y sigue ahí al reabrir hasta que importes algo o
      lo descartes con "Entendido".

Las fechas son las de tu ordenador (hora local).

Desde **Ajustes** puedes:

- Ver la versión instalada y pulsar **Buscar actualizaciones**.
- **Abrir la carpeta de datos.**
- **Exportar copia**: eliges una carpeta y se crea dentro `trading-journal-FECHA-HORA` con `data.json` y `media/`.
- **Importar copia**: acepta esa carpeta (su `data.json`) o cualquier `.json` suelto, incluidos los de `backups/`.
  Si hay una carpeta `media/` junto al fichero, se copian las capturas que falten. Antes de sustituir nada se pide
  confirmación y se guarda el estado actual en `backups/antes-de-importar-FECHA-HORA.json`. Si el fichero no es una
  copia válida se avisa y no se cambia nada.
- **Segunda copia**: elige una carpeta (por ejemplo, de la nube) y en cada guardado se copia allí lo mismo que en
  `backups/` (los dos ficheros del día y las capturas). Todo va a una subcarpeta propia, `Trading Journal - copias`;
  no se toca nada más de la carpeta elegida. No se admite la carpeta de datos ni una que esté dentro o la contenga. Si la
  carpeta no está disponible, la aplicación sigue guardando con normalidad y te avisa. "Quitar" deja de copiar sin
  borrar nada.

Si falla un guardado, aparece un aviso que no se quita hasta que se guarda bien, con un botón **Reintentar**; los
cambios siguen en pantalla y la aplicación lo reintenta sola. Al cerrar la ventana espera a terminar de guardar. Si
`data.json` está dañado, la aplicación lo aparta, te dice dónde y puedes importar la última copia desde Ajustes. El
botón de datos de ejemplo llena la aplicación con una cuenta ficticia; lo que ya tengas no se toca.

## Cómo se calculan las cifras

- Solo cuentan las operaciones **cerradas**; las que marcas como abiertas
  quedan registradas pero no afectan a ningún número.
- El resultado de un día se imputa a su **fecha de cierre**, que es cuando se
  realiza el beneficio o la pérdida.
- El **porcentaje diario** se calcula sobre el balance con el que empezó esa
  jornada, no sobre el capital inicial. Así un 1 % de enero y uno de diciembre
  significan lo mismo.
- El **porcentaje total** sí va sobre el capital inicial de la cuenta.
- El **resultado** de una operación es `(salida − entrada) × cantidad × multiplicador − comisiones`.
  El multiplicador sale del catálogo de instrumentos (NQ = 20 $ por punto).
  En pares como USDJPY se divide además por el precio.
- El **riesgo** se rellena solo con `|entrada − stop| × cantidad × multiplicador`,
  para que cada operación tenga un valor de R.
- El **múltiplo de R** sale de dividir el resultado entre el riesgo que anotaste
  en esa operación. Si no anotas riesgo, esa operación no entra en las medias
  de R.
- El **factor de beneficio** es la suma de las ganancias dividida entre la suma
  de las pérdidas.
- La **máxima caída** se mide operación a operación sobre la curva de capital,
  desde cada máximo alcanzado.
- Al escribir números, la **coma** es siempre decimal y un punto repetido son
  miles (`1.000.000`). Un punto suelto es decimal en precios y porcentajes; en
  cantidades y dinero, `234.567` se lee como 234567 (3 cifras detrás), y
  `0.125` o `12.5` como decimales. Si algo no se entiende, el campo avisa y no
  deja guardar. Debajo del campo se ve cómo se guardará. Los avisos de la
  operación (stop u objetivo del lado equivocado) no bloquean; un cierre
  anterior a la apertura sí.

Sobre la disciplina:

- El **seguimiento del plan** de una operación es cuántos pasos marcaste entre
  el total que tenía la estrategia en ese momento. El número de pasos se guarda
  con la operación, así que editar la estrategia más adelante no cambia lo que
  ya está registrado.
- El porcentaje que ves en el resumen es la **media de esos porcentajes**, una
  operación un voto, sin ponderar por dinero.
- Una operación cuenta como **fuera de plan** si se queda por debajo del 80 % o
  si le falta algún paso marcado como crítico.
- El **riesgo respetado** es el porcentaje de comprobaciones superadas sobre
  todas las que se pudieron hacer. Cada límite se comprueba solo cuando hay
  datos para ello: si no anotas el riesgo de una operación, esa operación no
  entra en la comprobación del riesgo máximo.
- Los límites en porcentaje se miden sobre el **balance con el que empezó el
  día**, igual que el resultado diario.
- Los límites de jornada (operaciones al día, pérdida diaria, parar tras varias
  pérdidas) se comprueban una vez por día, no por operación.

Al ver "todas las cuentas" a la vez, los capitales iniciales se suman. Si
mezclas cuentas en monedas distintas, los importes se muestran en la moneda más
repetida sin convertir: para comparar de verdad, mira cada cuenta por separado.

## Estilo

Oscuro **OLED**: fondo negro puro, superficies que suben por luminancia en vez
de por sombra (`#121212` para tarjetas, `#1a1a1a` para campos), esquinas de
10px, tipografía de sistema y transiciones de 150 ms. Pensado para mirar
números durante horas sin que canse la vista.

El reparto de color es la regla que lo mantiene legible:

| Color | Hex | Para qué |
| --- | --- | --- |
| Azul | `#3D9BFF` | Interfaz: botón principal, sección activa, foco, día de hoy |
| Verde | `#39FF14` | Resultados en positivo |
| Rojo | `#FF6B6B` | Resultados en negativo |
| Ámbar | `#FFC14D` | Avisos y valoraciones |

El verde y el rojo están **reservados a los resultados**: si algo aparece verde
en esta aplicación es porque se ha ganado dinero, nunca porque sea un botón.
Por eso las acciones son azules. Los días del calendario usan versiones
apagadas de esos mismos colores como fondo (`#0F2A0C` y `#2A0D0D`) con la cifra
en el tono vivo encima.

En tema claro cambian los valores pero no los papeles: el azul baja a `#0A63D4`
y el verde a `#12873F` para conservar 4,5:1 sobre blanco, ya que el verde neón
sobre fondo claro es ilegible.

Todo sale de variables CSS al principio de `src/styles.css`: cambiar `--accent`
cambia el color de acción en toda la aplicación.

## Cómo está hecho

Electron con React y TypeScript, empaquetado con Vite. Los datos se guardan en
un único JSON con escritura atómica (primero a un fichero temporal y luego se
renombra), de modo que un cierre inesperado no deja la base a medias. La
interfaz no tiene acceso a Node: todo lo que toca el disco pasa por el puente
definido en `electron/preload.js`.

```
electron/     proceso principal, actualizador y puente con el sistema de ficheros
src/lib/      cálculo de métricas y disciplina, formato, almacenamiento
src/components/  calendario, gráficos, formularios, editor de bloques
src/views/    una carpeta por sección de la aplicación
```
