# Pupusa Royale

![Pupusa Royale](public/art/brand/wordmark.png)

**No gana quien cobra más. Gana quien le lee la jugada a la mancha.**

Pupusa Royale es un juego de fiesta para el navegador, en español salvadoreño. Cada jugador elige en secreto a cuánto vende sus pupusas. El precio más alto no gana por sí solo: cada precio tiene su propio pozo de ventas, y ese pozo se reparte entre quienes lo eligieron. Para ganar hay que leer a la mancha, no solo subirle al precio.

**Sitio:** https://pupusa-royale.vercel.app. Por ahora muestra la bienvenida. Las partidas en vivo están en integración (ver [Estado](#estado)).

## Cómo se juega

Así funciona la partida de tres rondas que estamos integrando. El servidor controla los tiempos:

1. **Sala de espera, solo al inicio (5 s).** Poné nombre a tu pupusería y entrá a la sala compartida. La espera solo existe antes de la primera ronda. Si llegás con la partida ya andando, mirás como espectador hasta la siguiente.
2. **En cada ronda: elección (15 s).** Un toque confirma tu precio. Ya no lo podés cambiar y los demás jugadores no lo ven hasta el cierre. Si no elegís, sumás $0 en esa ronda.
3. **Después: revelación (6 s).** La Jefa destapa quién eligió qué y cómo se repartió cada pozo.

| Ronda | Precios | Regla |
|---|---|---|
| 1 · Apertura | $1 · $1.50 · $2 | Los tres precios arrancan con pozos de venta iguales |
| 2 · Mercado | $1 · $1.50 · $2.50 | Cada pozo se reparte entre quienes lo eligen |
| 3 · Mercado final | $1 · $1.50 · $2.50 | Igual, pero paga **×2** |

Gana el total más alto. Si hay empate con puntaje positivo arriba, la corona se comparte. Sin ventas, no hay campeón. La revancha arranca solo cuando alguien la pide.

**Las cuentas.** Todo se calcula en centavos enteros. Cada pozo se divide entre quienes lo eligieron, redondeando hacia abajo; los centavos sobrantes se descartan. En la última ronda, ese resultado se duplica.

> **Ejemplo ilustrativo: cuatro puestos en la última ronda.** Los pozos son $24.00 ($1), $24.00 ($1.50) y $20.00 ($2.50). Tres eligen $2.50: se reparten $20.00, a cada uno le tocan $6.66 y el ×2 los deja en $13.32. El cuarto elige $1: se queda con los $24.00 completos y el ×2 los convierte en $48.00. Son cifras calculadas con las reglas, no una partida grabada.

**Sin dinero de verdad.** Los montos son puntaje del juego. No hay apuestas, pagos ni premios.

Si jugás solo, los rivales de computadora aparecen identificados como tales. No son personas ni repeticiones de partidas anteriores.

## La Jefa y la mancha

![La Jefa](public/art/host/neutral.png)

**La Jefa** conduce la partida. Su narración usa textos predefinidos según el resultado; nada se genera con IA durante la partida. Sus expresiones (`neutral`, `welcoming`, `skeptical`, `delighted`, `sympathetic`) están en `public/art/host/`.

El Pilas, La Mera Mera, El Tranqui y La Chispa forman el elenco visual aprobado. Son personajes cosméticos, sin poderes; esta primera versión no incluye selección de avatar.

| El Pilas | La Mera Mera | El Tranqui | La Chispa |
|---|---|---|---|
| ![El Pilas](public/art/avatars/pilas.png) | ![La Mera Mera](public/art/avatars/mera-mera.png) | ![El Tranqui](public/art/avatars/tranqui.png) | ![La Chispa](public/art/avatars/chispa.png) |

## Arte y música

El arte es pixel art original y aprobado, de bloque grueso, con bordes duros y fondos transparentes. Las imágenes siempre conservan su proporción. Las rutas, los IDs y las dimensiones canónicas están en [`public/art/manifest.json`](public/art/manifest.json), y los detalles, en [`public/art/README.md`](public/art/README.md). Las hojas de referencia son material de diseño, no capturas del juego.

El tema original es **Xuc del Comal**, inspirado en el xuc y la cumbia en clave chiptune. Es un loop de 16 segundos.

- MIDI canónico: [`public/audio/pupusa-royale.mid`](public/audio/pupusa-royale.mid)
- Vista previa para escuchar: [`public/audio/pupusa-royale-preview.wav`](public/audio/pupusa-royale-preview.wav)
- Documentación: [`public/audio/README.md`](public/audio/README.md)

El módulo de reproducción Web Audio ya está en el repositorio: interpreta el MIDI, espera un gesto del usuario y admite silencio. Su conexión a los controles de la partida todavía está pendiente. El juego se tiene que entender completo sin sonido; no afirmamos una certificación de accesibilidad.

## Cómo funciona por dentro

- **Una sola app** de Next.js, TypeScript y React, desplegada en Vercel.
- **Supabase Auth anónimo** para identificar a cada jugador, sin correo ni contraseña.
- **Postgres manda.** Funciones RPC llevan el estado de la partida, los plazos, las elecciones ocultas y los puntajes. El navegador muestra los resultados que valida el servidor.
- **Realtime solo avisa.** Una señal hace que el cliente pida el estado actualizado que valida el servidor. Si Realtime falla, el cliente se reconcilia igual consultando de nuevo al servidor.

## Estado

| Pieza | Estado |
|---|---|
| Bienvenida en https://pupusa-royale.vercel.app (metadatos es-SV) | En línea |
| Interfaz de tres rondas, arte, MIDI/WAV, módulo Web Audio, proyector y adaptador TypeScript | En el repositorio |
| SQL del backend | En el Supabase hospedado; pendiente de integrarse al repositorio |
| Verificación de partidas en producción y controles de sonido en la partida | En integración |

Que algo esté implementado en el código no significa que esté verificado en producción. Esta tabla se actualiza conforme se verifica cada pieza. Lugar, Evento, récords persistentes, selección de avatar y tarjetas para compartir quedan pausados para después del núcleo jugable; no forman parte de esta entrega.

## Brief para video conceptual (sugerido, 45–60 s)

Este brief es para editores y generadores de video con IA. Con lo que hay hoy se puede armar un **video conceptual** usando el arte real del repositorio, textos en pantalla y la vista previa musical. Animar esos PNG (paneos, zooms, entradas) es movimiento editorial, no gameplay. Las capturas de interfaz se usan solo cuando la partida esté probada. Nunca hay que generar ni simular pantallas de juego para presentarlas como reales.

**Todo el guion de abajo es una propuesta:** las escenas, los textos y la narración son sugerencias, no la interfaz real ni frases dentro de la app. El video siempre debe llevar subtítulos, sin destellos, y ninguna instrucción puede depender solo del audio.

Música de fondo: `public/audio/pupusa-royale-preview.wav`.

| Tiempo | Visual sugerido | Texto en pantalla sugerido | Narración sugerida |
|---|---|---|---|
| 0–5 s | `brand/wordmark.png` entra con golpe; `host/welcoming.png` | ¿El más caro gana? | «En Pupusa Royale, cobrar caro no siempre paga.» |
| 5–15 s | Los cuatro `avatars/*.png` en fila; `host/neutral.png`. *Opcional:* captura real de la elección, solo si ya fue probada | 3 rondas · precio secreto · 15 s | «Tres rondas. Poné tu precio en secreto. Un toque confirma tu jugada.» |
| 15–28 s | `host/skeptical.png`; tres avatares sobre una tarjeta «$2.50» y uno solo sobre «$1» (tarjetas editoriales, no interfaz) | Cada pozo se reparte entre quienes lo eligen | «¿Tres eligieron lo caro? Se reparten esa venta. Si vos elegiste un precio sin compañía, esa venta es toda tuya.» |
| 28–40 s | `host/sympathetic.png` → `host/delighted.png`; «×2» grande en pixel | Última ronda: paga ×2 | «Y ojo: la última ronda paga doble. Ahí se voltea todo.» |
| 40–50 s | `brand/emblem.png` con los cuatro avatares. *Opcional:* captura real de coronación y revancha, solo si ya fue probada | Gana el total más alto · ¿Revancha? | «Gana quien sume más. ¿Empate? Corona compartida. ¿Otra? Volvé al comal.» |
| 50–58 s | `brand/wordmark.png` y la URL | pupusa-royale.vercel.app · Partidas en preparación | «Pupusa Royale. Leé a la mancha, no solo al precio.» |

Todas las rutas de imagen son relativas a `public/art/`.

## Para desarrollo

Se necesita Node 24 (ver `package.json` y `.nvmrc`).

```bash
npm ci
cp .env.example .env.local
npm run dev
```

La bienvenida actual funciona sin variables de entorno. Para la integración multijugador, configurá Supabase:

```bash
NEXT_PUBLIC_SUPABASE_URL=https://<tu-proyecto>.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<tu-clave-publicable>
# Opcional: si no se define, se usa la sala compartida sembrada
NEXT_PUBLIC_GAME_ROOM_ID=<id-de-sala>
```

Las partidas requieren Auth anónimo habilitado y el esquema, las RPC y la sala inicial en Supabase. Ese SQL ya corre en el proyecto hospedado, pero todavía no está versionado en este repositorio, así que montar un backend propio queda pendiente hasta que se integre. Las variables por sí solas no habilitan una partida. El adaptador usa una sala compartida por defecto.

Nunca pongás claves `service_role` ni de administración en el navegador.

Comandos de verificación: `npm run lint`, `npm run typecheck` y `npm run build`.

Alcance y siguientes verificaciones: [`docs/PLAN.md`](docs/PLAN.md).
