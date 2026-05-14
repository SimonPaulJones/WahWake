# WahWake

A local web based audio loop machine built with plain Node, Web Audio, MediaDevices, and MediaRecorder.

## Run

```bash
npm start
```

Open `http://127.0.0.1:5173`.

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
