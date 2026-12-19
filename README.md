# tuldMi

[Product site](https://spillerstech.us/tuldMi/) · [Guide](https://spillerstech.us/tuldMi/guide.html)

**Your conversations, remembered.**

tuldMi sits quietly in your system tray, listens to the microphone and system audio you allow,
keeps only the speech, transcribes it on your computer, and gives you a calm, searchable,
playable timeline of what was said. Processing is local by default; optional server processing
offloads queued speech to OpenAI or your own authenticated service.

![tuldMi timeline](docs/screenshots/timeline-dark.png)

> Screenshots of the timeline, search and settings use tuldMi's built-in, clearly labelled
> **demo data** (note the "Demo data" pill); the welcome screen below is the real app.

| | |
|---|---|
| ![Search](docs/screenshots/search-palette.png) | ![Expanded event](docs/screenshots/event-expanded.png) |
| ![Settings — transcription](docs/screenshots/settings-transcription.png) | ![Real app — welcome](docs/screenshots/app-welcome.png) |

## What it does

- **Ambient capture** of your microphone (**Me**) and your computer's audio output (**Remote**,
  e.g. the other side of a call), as separate tracks.
- **Keeps only speech.** Silero voice-activity detection runs locally; silence is never stored.
  Pre-roll (300 ms) and post-roll (700 ms) keep word edges; long speech is split with overlap so
  nothing falls between segments.
- **Local transcription** with whisper.cpp. You choose and download a model on first run (74 MB
  to 547 MB); audio keeps being captured and queued until one is installed.
- **Timeline** grouped by day and conversation, with quiet gaps collapsed, live arrivals that
  never yank your scroll position, and a "Back to live" pill.
- **Remote speakers, separated (off by default)**: the other side of a call is labelled by voice,
  Speaker 1, Speaker 2…, within each conversation, and you can name them. Runs on your computer
  with two small models you download on request; voice fingerprints are never saved. Earlier
  conversations whose audio you kept can be separated too. See
  [docs/design/speakers.md](docs/design/speakers.md).
- **Music isn't transcribed** (on by default): music and singing with nobody talking show as a
  collapsed Music row instead of lyrics, judged on your computer by a small bundled classifier.
  Speech over music is still transcribed, and **Transcribe anyway** fixes a wrong call.
- **Copy what was said**: copy the latest or selected conversation from the timeline toolbar,
  or use **Copy conversation** on a conversation header. **Copy last 30 min** looks back from
  now. **Copy time range…** includes recordings started at or after Start and before End
  in your local time, including older history. Shift+click or Shift+J/K extends a row selection,
  and Cmd/Ctrl+C copies it. When the app needs to load more history, **Copy prepared transcript**
  appears when it is ready. Copied lines include timestamps and speakers.
- **Instant full-text search** (SQLite FTS5) with highlights, Me/Remote and date filters, speaker
  names, and jump-to-moment.
- **Playback** of retained audio with a scrubbable waveform and speed control.
- **Retention you control**: delete audio right after transcription, keep 7 days, 30 days, or
  forever. Transcripts are kept independently.
- **Tray-first**: recording state always visible, pause/resume from the tray or a global
  shortcut (default **Ctrl+Shift+`**, **⌥⌘`** on a Mac), closing the window keeps listening (and tells you so).
- **Export** to Markdown or JSON. Delete one event, its audio, or everything.
- **AI assistants (MCP), off by default**: `tuldmi-mcp` lets Claude, Cursor, Codex and other MCP
  clients search and read your transcripts over stdio, read-only. Your side only and the last 30
  days unless you widen it; the other side of calls and audio are separate opt-ins. See
  [docs/mcp.md](docs/mcp.md).

## Shared library

Sign in to the same homelab account on both laptops and enable shared storage in Transcription settings. The shared timeline combines speech by capture time and laptop, with transcript search and audio playback. Each laptop controls its local audio cache and the homelab sets retention for shared copies. [Setup and storage](docs/SERVER.md).

## Privacy

No telemetry or cloud dependency. Local mode only downloads models you explicitly choose,
verified by SHA-256. Opt-in server mode uploads queued and future speech to your configured
service using an OpenAI API key or Authentik sign-in for your own server; see
[cloud setup and costs](docs/CLOUD-COSTS.md) and [server setup](docs/SERVER.md). Recording conversations is
regulated — you are responsible for consent laws and workplace policy. Full details, including
what is **not** yet protected (no encryption at rest): [docs/PRIVACY.md](docs/PRIVACY.md).

## Platforms

| Platform | Status |
|---|---|
| Windows 11 x64 | **Supported** — mic + WASAPI loopback (verified) |
| Windows 10 x64 | **Unverified** — built for it, not yet tested on it |
| macOS 15.4+ Apple Silicon | **Preview** — mic (Core Audio) + system audio (Core Audio process tap); ad-hoc signed, not notarized |
| Linux | Not yet — needs a PipeWire provider |

## Install

**Windows:** download `tuldMi_<version>_x64-setup.exe` from the
[latest release](https://github.com/Spillers-Technology/tuldMi/releases/latest) and run it (per-user install,
no admin rights needed). The installer, the app and the uninstaller are Authenticode-signed
(`CN=Joseph Spillers`, Azure Artifact Signing, RFC 3161 timestamped). As a new publisher, SmartScreen
may still show a reputation prompt for the first downloads. Verify a download with
`Get-AuthenticodeSignature` and the published `.sha256`.

**macOS (Apple Silicon, 15.4+):** download `tuldMi_<version>_aarch64.dmg` and drag tuldMi to
Applications. It is ad-hoc signed but **not notarized** yet, so macOS blocks the first open: open
it once, then choose *Open Anyway* in System Settings → Privacy & Security. Check the download
against the published `.sha256` (`shasum -a 256 -c`). Details: [docs/INSTALL.md](docs/INSTALL.md).

## Develop

Requirements: Rust stable, Node 22+, and a C/C++ toolchain with CMake and libclang (Windows:
Visual Studio Build Tools + LLVM; macOS: Xcode command line tools + CMake). See
[CONTRIBUTING.md](CONTRIBUTING.md).

The Windows app now enables Vulkan acceleration by default. Windows GPU builds also require the Vulkan
SDK and Ninja; see [GPU setup and measured performance](docs/GPU.md). A CPU-only build remains
available. Mac builds select Metal automatically. Optional OpenAI key setup and eight-hour cost math: [cloud transcription](docs/CLOUD-COSTS.md).

```
npm install
npm run tauri dev      # the app
npm run dev            # frontend only, in a browser, on labelled demo data
cargo test -p tuldmi-engine
node scripts/sherpa-libs.mjs   # once: pinned sherpa-onnx libraries for the speaker worker
cargo build -p tuldmi-speakers # the worker `npm run tauri dev` finds next to the app
```

Architecture: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) · IPC contract: [docs/IPC.md](docs/IPC.md) ·
Models and licenses: [docs/MODELS.md](docs/MODELS.md) · Releasing: [docs/RELEASE.md](docs/RELEASE.md)

## Current limitations

- macOS is a preview: Apple Silicon and macOS 15.4+ only, not notarized, and because each build
  is ad-hoc signed macOS asks for microphone and system-audio permission again after an update.
  If permission is denied, macOS delivers silence rather than an error.
- No Linux build yet.
- Remote speaker separation is per conversation: tuldMi doesn't recognize the same person across
  meetings (nothing about their voice is kept). Someone who only says a few short words stays
  "Remote", and voices that sound alike, crosstalk, or heavily compressed calls can be mixed up.
  Your own microphone is never split, so people in the room with you are all "Me".
- No encryption at rest (database and audio are protected by your OS account / disk
  encryption only).
- Windows GPU builds require a Vulkan-capable driver and its loader; Macs use Metal. A separate CPU build is available.
  First inference can include substantial shader warmup; sustained capture capacity still needs
  validation on your workload. See [GPU measurements](docs/GPU.md).
- Physically unplugging a device and switching the default device are handled in code and in
  tests with a simulated device, but have not yet been exercised on real hardware.
- No timeline virtualization yet — very long histories (many thousands of events) will get heavy.

## License

tuldMi is MIT-licensed ([LICENSE](LICENSE)). Third-party components and model weights keep their
own licenses: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md), [docs/MODELS.md](docs/MODELS.md).
