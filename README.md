# WahWake

A local web based audio loop machine built with plain Node, Web Audio, MediaDevices, and MediaRecorder.

## Windows Download

A pre-built Windows executable is included in this repository. No installation required.

**[Download wahwake.exe](https://github.com/SimonPaulJones/WahWake/raw/main/dist/wahwake.exe)**

Double-click `wahwake.exe`, then open `http://127.0.0.1:5173` in your browser.

## Run from Source

```bash
npm start
```

Open `http://127.0.0.1:5173`.

## Build Windows Executable

Requires Node.js 18+.

```bash
npm install
npm run build:win
```

Output: `dist/wahwake.exe` — a self-contained executable, no Node.js installation needed to run it.

## Alpha Notes

- Five loop slots are available.
- Arm one slot, then press `Record Armed Slot` to capture one full loop.
- Existing slots continue playing while the armed slot records.
- `Single` records Input A.
- `Dual Mix` records Input A and Input B into the same loop, panned slightly left and right.
- Per-slot controls include mute, clear, volume, pan, and +/- 10 ms offset.
- The visual metronome always follows the transport and groups beats by bar; the icon toggles only the audible click.
- Keyboard shortcuts: `Space` toggles play/stop, `R` records the armed slot, `1` to `5` arms slots.

Browser microphone recording requires a secure context. `localhost` and `127.0.0.1` are allowed by current desktop browsers.
