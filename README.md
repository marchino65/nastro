# Nastro 🎛️📼

<p align="center"><img src="docs/screenshot.png" width="360" alt="Nastro"></p>

Lettore musicale desktop in stile retrò anni '90 per Windows: pannello compatto con display LCD,
equalizzatore a 10 bande, playlist, visualizzatore, **skin** e **plugin** installabili,
copertine scaricate automaticamente da Internet. Progettato con la sicurezza come priorità.

## Funzioni

- **Formati**: MP3, FLAC, OGG/Opus, WAV, M4A/AAC, WebM
- **Equalizzatore a 10 bande** (31 Hz – 16 kHz, ±12 dB) + preamplificatore, **68 preset** in tre gruppi
  (generi musicali, ascolto e dispositivi, effetti strani come Radio Vintage, Telefono, Sott'acqua), on/off.
  Scegliendo un preset il preamplificatore si abbassa da solo per evitare distorsioni
- **Bilanciamento** e volume, salvati tra una sessione e l'altra
- **Playlist**: aggiungi file o cartelle, trascina file dentro la finestra, riordina trascinando,
  ricerca, ordinamento (titolo/artista/album/file/mescola), multi-selezione (Ctrl/Shift),
  apri/salva **M3U/M3U8**, ripristino automatico all'avvio
- **Casuale** e **Ripeti** (no / tutto / uno)
- **Radio web**: incolla l'indirizzo di uno stream (anche `.m3u` / `.pls` e stream **HLS `.m3u8`** con segmenti AAC, MP3, MPEG-TS o fMP4), cerca tra migliaia di radio nel catalogo
  gratuito [Radio Browser](https://www.radio-browser.info) (filtro "Italia"), salva i preferiti, vedi il titolo del brano
  in onda. Equalizzatore e visualizzatore funzionano anche sulla radio
- **Visualizzatore**: barre di spettro con picchi, oscilloscopio, oppure un plugin (clic per cambiare)
- **Copertine**: prima quella incorporata nei tag, poi download da MusicBrainz + Cover Art Archive
  (gratuito, senza API key), con cache locale. Disattivabile dalle impostazioni.
- **Skin** (`.nastroskin`) e **plugin visualizzatore** (`.nastroplugin`)
- **Aggiornamento automatico** da GitHub: all'avvio (disattivabile) o da **? → Controlla aggiornamenti**.
  Con l'installer Nastro scarica la nuova versione, ne verifica l'impronta SHA-256 e si aggiorna da solo;
  la versione portatile e quella per Mac mostrano l'avviso con il link alla release
- **Mini-player** (pulsante ▣ o tasto `M`): una sola riga sempre in primo piano
- **Icona nell'area di notifica** accanto all'orologio, con play/pausa, avanti, indietro, mini-player ed esci.
  Opzionale: la ✕ nasconde Nastro nell'icona invece di chiuderlo
- **Italiano e inglese**: lingua automatica (quella del sistema) o scelta nelle impostazioni
- **Windows e macOS** (Intel e Apple Silicon)
- Menu **?** con informazioni, licenza, componenti di terze parti e scorciatoie
- Tasti multimediali della tastiera e controlli di Windows (Media Session)
- Scorciatoie: `Spazio` play/pausa · `S` stop · `N`/`P` successivo/precedente · `←`/`→` ±5 s ·
  `↑`/`↓` volume · `Canc` rimuovi · `Ctrl+A` seleziona tutto · `M` mini-player · clic sul tempo = tempo rimanente

## Download

Scarica l'ultima versione dalla pagina **Releases** del repository:

| Sistema | File |
|---|---|
| Windows (consigliato, si aggiorna da solo) | `Nastro-Setup-x.y.z.exe` |
| Windows portatile | `Nastro-x.y.z-win.zip` da estrarre e avviare (`Nastro.exe`) |
| Mac con chip Apple (M1, M2, M3, M4…) | `Nastro-x.y.z-mac-arm64.dmg` |
| Mac con processore Intel | `Nastro-x.y.z-mac-x64.dmg` |

### Mac: primo avvio

Nastro per Mac non è firmato con un certificato Apple (costa 99 $ l'anno), quindi macOS lo blocca al primo avvio.
Apri il `.dmg`, trascina **Nastro** in **Applicazioni**, poi:

1. prova ad aprirlo una volta (macOS dirà che non può verificarlo);
2. vai in **Impostazioni di Sistema → Privacy e sicurezza**, in fondo premi **Apri comunque** e conferma.

In alternativa, dal Terminale: `xattr -dr com.apple.quarantine /Applications/Nastro.app`

## Avvio rapido su Windows

**Senza installare nulla**: estrai lo zip portatile e avvia `Nastro.exe`.

### Dai sorgenti

Requisiti: [Node.js 22 LTS](https://nodejs.org) (o più recente).

```powershell
cd nastro
npm install
npm start            # compila e avvia l'app
```

### Creare l'installer

```powershell
npm run dist         # Windows: crea release\Nastro-Setup-x.y.z.exe (installer) e lo zip portatile
npm run dist:mac     # macOS (da eseguire su un Mac): crea i .dmg e gli zip per Intel e Apple Silicon
```

L'eseguibile non è firmato digitalmente: al primo avvio Windows SmartScreen può mostrare
"Windows ha protetto il PC" → *Ulteriori informazioni* → *Esegui comunque*.

Nastro resta volutamente senza firma: i certificati gratuiti (SignPath) sono riservati ai progetti con licenza
open source OSI, mentre Nastro vieta l'uso commerciale. Se in futuro si acquista un certificato, basta aggiungerlo
nei segreti del repository (`WIN_CSC_LINK` = file .pfx in base64, `WIN_CSC_KEY_PASSWORD` = password) e la
compilazione su GitHub firmerà l'installer da sola.

### Test

```powershell
npm test             # 46 test: zip-slip, zip bomb, URL, validazione skin/plugin/impostazioni, M3U
npm run typecheck
```

## Skin

Nastro include **26 skin a tema** (in `examples/skins/`, pacchetti pronti in `release/examples/skin/`
dopo `npm run pack:examples`):

| Feste e stagioni | Atmosfere | Retrò e strane |
|---|---|---|
| Natale · Bastoncino di Zucchero · Notte di Neve · Ghiaccio Eterno · Halloween · Casa Stregata · San Valentino · Pasqua in Pastello · Primavera in Fiore · Estate al Mare · Foglie d'Autunno | Oceano Profondo · Foresta Incantata · Vulcano · Galassia · Aurora Polare · Oro e Velluto · Tricolore | Synthwave 1986 · Vaporwave · Codice Verde · Terminale Ambra · Portatile 8-bit · PC Beige '95 · Jukebox Anni '50 · Gomma da Masticare |

![Le 26 skin](docs/skin.png)

**Editor integrato:** ⚙ → *Editor skin*. Parti da una skin esistente o da zero, scegli i 16 colori
(o genera una tavolozza completa da un solo colore, chiara, scura o a caso), il font e fino a tre immagini,
e vedi il risultato dal vivo sul lettore. *Salva e usa* la installa subito, *Esporta* crea un file
`.nastroskin` da condividere. Anche le skin create con l'editor passano dagli stessi controlli di sicurezza
dei pacchetti scaricati (colori validati, immagini ricodificate, pacchetto ri-verificato).

**Installazione:** ⚙ → *Installa skin* → seleziona uno o più file `.nastroskin` (Ctrl+A per prenderli tutti)
→ la skin si sceglie dalla lista con *USA*.

Le skin vengono generate dallo script `python3 scripts/make-skins.py` (richiede Pillow): puoi modificarlo
per crearne di nuove. Ogni skin è un file `.zip` rinominato in `.nastroskin` con dentro `skin.json` ed
eventuali immagini PNG/JPEG:

```json
{
  "id": "mia-skin",
  "name": "La mia skin",
  "author": "Io",
  "version": "1.0.0",
  "font": "pixel",
  "colors": { "panel": "#1c2340", "lcdText": "#7cf5c8", "accent": "#b47cff", "vizBar": "#7cf5c8" },
  "images": { "panelTexture": "texture.png", "lcdTexture": "lcd.png", "logo": "logo.png" }
}
```

- `font`: `pixel`, `mono`, `sans`, `serif`
- `colors` (tutti `#rrggbb` o `#rrggbbaa`): `panel`, `panelEdge`, `text`, `textDim`, `lcdBg`, `lcdText`,
  `accent`, `accent2`, `button`, `buttonText`, `playlistBg`, `playlistText`, `playlistSelected`,
  `vizBar`, `vizPeak`, `vizBg`
- `images`: `panelTexture`, `lcdTexture`, `logo`

## Plugin visualizzatore

Un plugin è un `.zip` rinominato in `.nastroplugin` con `manifest.json` e `plugin.js`.
Esempio completo in `examples/plugins/stelle/`.

```js
nastro.register({
  init(ctx, width, height) { /* opzionale */ },
  render({ ctx, width, height, freq, wave, time, colors }) {
    // ctx: OffscreenCanvasRenderingContext2D · freq/wave: Uint8Array · colors: { bar, peak, bg }
  },
});
```

Dopo l'installazione il plugin è **disattivato**: va attivato da ⚙ (con conferma), poi si sceglie
cliccando sul visualizzatore.

## Sicurezza

| Area | Protezione |
|---|---|
| **Electron** | `contextIsolation`, `sandbox` su tutti i renderer, `nodeIntegration` off, niente `webview`, DevTools disattivati nella versione installata, menu rimosso, istanza singola |
| **Fuses** dell'eseguibile | `RunAsNode` off, `NODE_OPTIONS` e `--inspect` ignorati, caricamento solo da `app.asar` con verifica d'integrità, cookie cifrati |
| **CSP** | `default-src 'none'`, script solo dall'app, niente `eval`, `connect-src 'none'`: l'interfaccia **non può** fare richieste di rete |
| **Navigazione** | Bloccate nuove finestre, navigazioni, redirect, download e tutti i permessi (microfono, notifiche, ecc.) |
| **IPC** | API minima via `contextBridge`; il main verifica il mittente (frame `app://nastro`) e valida ogni argomento |
| **File audio** | Il renderer non vede mai i percorsi: usa token opachi. Il protocollo `app://nastro/media/<token>` serve solo file scelti dall'utente, file regolari con estensione audio. Percorsi UNC (`\\server\...`) e URL nelle M3U ignorati (evita leak NTLM) |
| **Tag/metadati** | Parsing con `music-metadata` con timeout; testi ripuliti da caratteri di controllo e bidi; tutto mostrato con `textContent`, mai HTML |
| **Radio web** | Stream aperti solo su azione dell'utente; solo `http`/`https`; bloccati `file://`, credenziali negli URL e qualsiasi indirizzo locale o privato (localhost, 192.168.x.x, 10.x, link-local, IPv6 locali…), controllato **sull'IP reale al momento della connessione**, redirect compresi (protezione da DNS rebinding e da attacchi verso router/NAS di casa). Il renderer non tocca la rete: lo stream passa dal processo principale, che accetta solo contenuti audio, rimuove i metadati ICY e ne mostra il titolo ripulito come testo. Playlist M3U/PLS/HLS limitate e validate: ogni playlist e ogni segmento HLS passa dagli stessi controlli, gli stream HLS cifrati (DRM) vengono rifiutati. Gli stream HTTP non cifrati sono segnalati con un avviso |
| **Copertine** | Solo HTTPS verso `musicbrainz.org`, `coverartarchive.org`, `*.archive.org`; ogni redirect è controllato da un filtro di sessione dedicato; timeout e limite dimensione; senza cookie/referer; rispetto del limite 1 richiesta/s di MusicBrainz. Le immagini sono verificate dai *magic bytes*, decodificate e **ricodificate** (via metadati e payload nascosti) |
| **Skin** | Solo dati: JSON con schema rigido (campi sconosciuti rifiutati), colori validati con regex (niente CSS injection), immagini ricodificate in PNG. Nessun CSS/HTML/JS dalle skin |
| **Pacchetti zip** | Niente estrazione dai nomi dell'archivio (zip-slip impossibile) + rifiuto di `..`, percorsi assoluti, backslash, link simbolici, file cifrati, estensioni non ammesse; limiti su numero file, dimensione reale e rapporto di compressione (anti zip-bomb) |
| **Plugin** | Eseguiti in un **Web Worker isolato**: niente DOM, Node, rete (`fetch`/`XHR`/`WebSocket`/`importScripts` rimossi e bloccati dalla CSP e dal filtro di sessione), niente `eval`. Ricevono solo lo spettro audio, mai nomi o percorsi dei brani. Watchdog che li ferma se si bloccano. Consenso esplicito in una finestra nativa per installare e per attivare; hash SHA-256 verificato a ogni avvio (un plugin modificato su disco non parte) |
| **Aggiornamenti** | Solo l'API `releases/latest` di questo repository, via HTTPS e con il filtro di sessione; l'installer viene scaricato solo da `github.com/marchino65/nastro/releases/download/…` (e dai server di GitHub a cui reindirizza), con dimensione e **impronta SHA-256** dichiarate da GitHub verificate prima dell'avvio; file scartato se non corrisponde. Nessun dato personale inviato, controllo disattivabile |
| **Impostazioni** | Validate a ogni lettura/scrittura, scrittura atomica |

`npm audit --omit=dev` → 0 vulnerabilità nel codice distribuito (gli avvisi residui riguardano
solo gli strumenti di build).

## Struttura

```
src/main/       processo principale (finestra, IPC, protocolli, copertine, skin/plugin, archivi)
src/preload/    ponte contextBridge
src/renderer/   interfaccia (HTML/CSS/TS), motore audio, EQ, visualizzatore, host dei plugin
src/shared/     tipi e validatori puri (testati)
test/           test automatici (vitest)
examples/       skin e plugin di esempio
```

## Licenza

**Copyright © 2026 marchino65.** Nastro è software a sorgente aperto **per uso non commerciale**, distribuito con la
licenza [PolyForm Noncommercial 1.0.0](https://polyformproject.org/licenses/noncommercial/1.0.0) (testo completo in `LICENSE`).

- ✔ Gratis per uso personale, hobby, studio, ricerca, scuole, no-profit ed enti pubblici
- ✔ Puoi leggere, modificare e condividere il codice alle stesse condizioni, mantenendo l'avviso di copyright
- ✘ Vietato l'uso commerciale (vendita, prodotti o servizi a pagamento) senza un permesso scritto di marchino65

Siccome vieta l'uso commerciale, Nastro è *source-available* e non "open source" secondo la definizione OSI.
Le licenze dei componenti di terze parti (Electron, Chromium, librerie npm) sono in `THIRD_PARTY_NOTICES.txt`,
generato a ogni build, e nella finestra **? → Informazioni su Nastro** dell'app.
