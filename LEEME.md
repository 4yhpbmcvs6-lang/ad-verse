# AD-VERSE · El UNO de la publicidad digital

«Juega, descubre y domina la publicidad digital»

Aplicación web multijugador **real** para 4 equipos (un ordenador por equipo) y una pantalla de presentador para el proyector. Partida máxima de 10 minutos.

---

## 1. Cómo funciona la conexión (léelo primero)

AD-VERSE incluye **su propio servidor** (`server.js`). Ese servidor es el que manda:

- guarda la partida, reparte las cartas y controla los turnos y el cronómetro de 10:00;
- envía a **cada ordenador solo sus cartas** (las demás no viajan nunca a ese navegador);
- no envía la respuesta correcta de una pregunta hasta que el equipo responde;
- sincroniza los 4 ordenadores + el proyector en tiempo real.

**No hace falta Firebase ni Supabase ni ninguna credencial.** Se eligió un servidor propio porque, con Firebase o Supabase, las cartas ocultas y el control de turnos exigirían además funciones de servidor y reglas de seguridad; aquí ya está todo resuelto. Lo único que necesitáis es **poner el servidor en marcha** en un sitio al que lleguen los 5 ordenadores. Tenéis tres opciones:

| Opción | Qué necesitáis | Recomendada si… |
|---|---|---|
| **A. Publicar en Render (gratis)** | Cuenta de GitHub y de Render | Queréis un enlace `https://…` que funcione desde cualquier red |
| **B. Un portátil como servidor** | Node.js instalado en un portátil | Todos los ordenadores están en la **misma Wi-Fi** |
| **C. Portátil + túnel** | Node.js + `cloudflared` | La Wi-Fi de la universidad bloquea la opción B |

---

## 2. Opción A — Publicar gratis en Render (enlace público)

1. Cread una cuenta en **github.com** y un repositorio nuevo (por ejemplo `ad-verse`).
2. En el repositorio pulsad **«Add file → Upload files»** y arrastrad **todo el contenido** de esta carpeta (`server.js`, `package.json`, `render.yaml`, las carpetas `public`, `game` y `test`). Pulsad **Commit**.
3. Entrad en **render.com** con vuestra cuenta de GitHub → **New → Web Service** → elegid el repositorio.
4. Configuración:
   - **Runtime:** Node
   - **Build Command:** `echo ok` (no hay dependencias que instalar)
   - **Start Command:** `node server.js`
   - **Instance Type:** Free
5. Pulsad **Create Web Service**. En 1-2 minutos tendréis una dirección del tipo `https://ad-verse-xxxx.onrender.com`.
6. Esa dirección es la que abren los 4 equipos y el proyector.

⚠️ **Importante:** el plan gratuito de Render «se duerme» tras 15 minutos sin uso y tarda alrededor de un minuto en despertar. **Abrid el enlace 5 minutos antes de la presentación** y dejadlo abierto. Si el servidor se reinicia, las partidas en curso se pierden (habría que crear otra).

---

## 3. Opción B — Un portátil como servidor (misma Wi-Fi)

1. Instalad **Node.js (versión LTS)** desde https://nodejs.org en UN portátil.
2. Abrid esta carpeta y haced doble clic en:
   - Windows: **`INICIAR-WINDOWS.bat`** (si Windows pregunta por el firewall, pulsad **Permitir acceso**).
   - Mac: **`INICIAR-MAC.command`** (si macOS lo bloquea: clic derecho → Abrir).
   - O desde una terminal: `node server.js`
3. La ventana mostrará algo así:
   ```
   ➜  En este ordenador:  http://localhost:3000
   ➜  En la misma red:    http://192.168.1.34:3000
   ```
4. Los demás ordenadores abren la dirección **«En la misma red»**.
5. **No cerréis esa ventana** mientras dure la partida.

⚠️ Muchas Wi-Fi universitarias (eduroam, por ejemplo) impiden que los ordenadores se vean entre sí. Si los otros ordenadores no cargan la página, **conectad los 5 ordenadores a la zona Wi-Fi de un móvil** o usad la opción A o C.

## 4. Opción C — Portátil + túnel público

Con la opción B en marcha, instalad `cloudflared` (https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/) y ejecutad:

```
cloudflared tunnel --url http://localhost:3000
```

Aparecerá una dirección `https://algo.trycloudflare.com` que funciona desde cualquier red mientras el portátil y la terminal sigan abiertos.

---

## 5. Cómo se juega en clase (guion de 10 minutos)

**Antes de empezar (no cuenta en los 10 minutos)**
1. Un ordenador pulsa **CREAR PARTIDA** → aparece un **código de 5 caracteres**. Ese ordenador será el **anfitrión** (el único que puede iniciar la partida): podéis elegir que sea un equipo o la pantalla de presentador.
2. Los otros equipos: **UNIRSE A UNA PARTIDA** → código → **Como equipo** → nombre, color e integrantes (2 a 6).
3. El ordenador del proyector: **UNIRSE A UNA PARTIDA** → código → **Pantalla de presentador**. (Si el anfitrión es un equipo, también puede abrir el presentador desde el enlace que aparece en su sala.)
4. Cuando estén los cuatro, el anfitrión pulsa **INICIAR PARTIDA**.

**Durante los 10:00 (cronómetro del servidor, igual en todas las pantallas)**
- **10:00 → 9:00 · Preparación:** se reparten 7 cartas y se muestran las reglas. Si los 4 equipos pulsan «¡ESTAMOS LISTOS!» (o el anfitrión pulsa «Empezar ya»), se juega antes.
- **9:00 → 2:00 · Juego:** turnos de 15 s para jugar carta y 15 s para debatir y responder. Aviso a los **5:00**.
- **2:00 → 0:00 · Cierre:** aviso de **tiempo limitado**, el juego termina solo y aparece la **clasificación**. Aviso final a los **0:30**.
- Si un equipo se queda sin cartas antes, la partida termina en ese momento y ese equipo gana.

**Al terminar:** «VOLVER A JUGAR» devuelve a los 4 equipos a la sala con los mismos nombres; «VOLVER AL INICIO» sale al menú.

---

## 6. Reglas implementadas

- Colores = categorías: 🟥 Formatos publicitarios · 🟦 Segmentación · 🟩 Ubicación y experiencia de usuario · 🟨 Estrategia.
- Número de la carta = dificultad de la pregunta: 0-3 fácil · 4-6 intermedio · 7-9 difícil.
- Se juega carta del mismo color o el mismo número/símbolo, o un comodín. Si no, se roba (una por turno) y se puede jugar la robada o pasar. Si se agota el tiempo del turno sin jugar, el equipo roba una carta y pasa.
- **+2**, **Salto**, **Reversa**, **Comodín**, **+4** (solo si no tenéis cartas del color actual). Los +2/+4 no se acumulan.
- **¡UNO!:** con 2 cartas, hay que pulsarlo antes de jugar la penúltima; si no, +2 cartas de penalización. Todas las pantallas avisan de la última carta.
- **Cartas especiales (+3):** 🔍 Detective (maqueta de una web ficticia), 🏹 Target, ♟️ Estrategia, ⚖️ Comparación (ordenador vs. móvil), 🎁 Publicidad sorpresa y ⚔️ Desafío (retáis a otro equipo: si falla, +3 para vosotros; si acierta, +2 para él).
- **Puntos:** correcta +2 · reto especial +3 · incorrecta 0.
- **Portavoces:** el servidor elige al azar a alguien del equipo que todavía no haya respondido; nadie repite hasta que haya participado todo el equipo.
- **Ganador:** quien se quede sin cartas; si nadie, más puntos → más aciertos → mayor participación.

---

## 7. Contenido educativo

- `game/questions.js`: **55 preguntas** (14 formatos, 12 segmentación, 13 ubicación/UX, 16 estrategia; 18 fáciles, 20 intermedias, 17 difíciles) + **30 retos especiales**. Tipos: test, verdadero/falso, análisis, identificación (respuesta escrita) y situaciones prácticas.
- Todo sale del trabajo sobre El Mundo (apartados 1-6, propuestas 7.1 y 7.2, comparación con El País y conclusión). Los casos inventados para plantear situaciones (marcas como «Lumo», «Diario Aurora»…) se marcan en pantalla como **🧪 Caso ficticio**.
- **La Propuesta 3 (7.3) está excluida por completo**: ninguna pregunta, opción, ejemplo, carta ni texto de la interfaz usa su contenido. La prueba automática comprueba que no aparezcan sus términos.
- El documento no trata la **segmentación geográfica**; las cartas con ese nombre lanzan preguntas generales de segmentación, sin inventar datos.
- Las opciones de las preguntas tipo test se barajan en cada partida y no se repite ninguna pregunta en la misma partida hasta agotar el banco.
- Para editar preguntas, abrid `game/questions.js` con cualquier editor de texto y seguid el mismo formato.

---

## 8. Ajustes (opcional)

Variables de entorno (en Render: *Environment*; en local: delante de `node server.js`):

| Variable | Por defecto | Qué controla |
|---|---|---|
| `PORT` | 3000 | Puerto del servidor |
| `ADVERSE_TOTAL_SEC` | 600 | Duración total (10:00) |
| `ADVERSE_PREP_SEC` | 60 | Preparación |
| `ADVERSE_CLOSING_SEC` | 120 | Cierre y clasificación |
| `ADVERSE_TURN_SEC` | 15 | Segundos para jugar carta |
| `ADVERSE_ANSWER_SEC` | 15 | Segundos para debatir y responder |
| `ADVERSE_REVEAL_SEC` | 6 | Segundos que se ve el resultado |

## 9. Comprobación automática

`npm test` (o `node test/run-tests.js`) arranca el servidor con tiempos acortados, conecta 4 equipos y un presentador y juega dos partidas completas. Comprueba: creación, acceso con código, sincronización, privacidad de cartas y respuestas, turnos, cartas especiales, preguntas, exclusión de la Propuesta 3, rotación de portavoces, puntos, cronómetro y avisos, final automático, clasificación y reinicio.

## 10. Archivos

```
server.js            servidor (salas, turnos, cronómetro, puntos, privacidad)
game/questions.js    banco de preguntas y retos
public/              interfaz (index.html, styles.css, app.js)
test/run-tests.js    prueba automática
INICIAR-WINDOWS.bat  arranque con doble clic (Windows)
INICIAR-MAC.command  arranque con doble clic (Mac)
render.yaml          configuración para Render
```

Requisitos: Node.js 18 o superior. Sin dependencias externas (no hace falta `npm install`). Navegadores: Chrome, Edge, Firefox o Safari actuales.
