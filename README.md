# MilkBot

Self-hosted WhatsApp AI and media automation bot built in Node.js (6 runtime dependencies), designed to run 24/7 on a Mac or an Android phone via Termux.

Tag the bot in a registered group or message it in DM to chat, build and compress PDFs, resize images, OCR text, scan QR codes, transcribe voice notes, make stickers with sound, download media, run group moderation, and play multiplayer mini-games.

## Highlights

| Area | What it does |
| --- | --- |
| **Multi-model AI** | Primary/backup failover (Gemini → NVIDIA) with tool calling, per-model rate-limit cooldowns, sliding-window chat memory with background user-note summarization, prompt-leak guards, and per-group `/ai on` / `/ai off` toggle. |
| **PDF & Image Tools** | Pure-JS photo-to-PDF generator (`/pdf`), lossless filename editor (`/rename`), embedded-JPEG PDF compressor with `xref` rebuilding (`/compress`), byte-budget image resizer (`/resize 200kb`, `800x600`), OCR (`/ocr`), QR generate/read (`/qr`, `/readqr`), and voice-note transcription (`/transcribe`). |
| **Media & Stickers** | Photo/GIF/video → WebP stickers with optional captions & audio (`/sticker`), sticker → image (`/image`), link downloads (`/download`), video → audio (`/audio`), meme sounds (`/sound`), FLAC/ALAC audio conversion (`/flac`, `/alac`), repacked stickers (`/steal`), and 12 anime reaction GIFs (`/hug`, `/slap`, `/kick`, ... in weeb mode). |
| **Games & Economy** | One game at a time per group (`/cancel` ends it): `/hangman`, `/flag`, `/pokeguess`, `/zoom`, `/closest` and `/math` (races people join with a reaction), `/whosaid`, `/bomb` / `/fuse`, `/act`, `/wyr`, `/poke` (Gen-3-style RPG backed by PokéAPI), hero card drops & decks (`/card`, `/pack`, `/claim`), 36 achievements (`/stones`), an all-game leaderboard (`/wins`), and per-group play coins (`/daily`, `/bet`, `/rob`, `/rich`). |
| **Group & Moderation** | Admin-only `/add`, `/remove`, `/warn`, `/unwarn`, `/promote`, `/demote`, `/mute`, `/unmute`, `/tagall`, `/delete`, `/language` (`english` / `hinglish`), `/welcome`, `/poll`, `/afk`, `/lore`, `/quote`, `/top`, and Sunday 8 PM `/recap`. |
| **Reliability & Safety** | Atomic JSON storage with daily backups and corruption recovery, global outbound send pacing to reduce ban risk, owner error DMs + `/health`, safe `ffmpeg` format/protocol whitelists, URL host allowlists, and a self-updating GitHub launcher with automatic crash rollback. |

## Architecture

```mermaid
flowchart LR
  WA["WhatsApp (Baileys)"] --> Trigger["trigger.js\nAuth & routing"]
  Trigger --> Pace["pace.js\nOutbound rate limiter"]
  Trigger --> Bot["bot.js\nCommand & AI dispatcher"]
  Bot --> Cmds["commands.js\nTools, games, admin"]
  Bot --> AI["gemini.js\nGemini + NVIDIA failover"]
  Cmds --> Media["pdf.js / tools.js / media.js\nsharp & ffmpeg pipelines"]
  Bot --> Store["store.js / state.js\nAtomic JSON + backups"]
  Ops["update.js / health.js / trouble.js\nSelf-update & crash alerts"] --> WA
```

## Quick Start

Requires **Node 22.13+**, **ffmpeg**, and **yt-dlp** (`brew install ffmpeg yt-dlp`). Instagram changes often — if downloads break, run `brew upgrade yt-dlp`.

```bash
cp .env.example .env   # fill in GEMINI_API_KEY and OWNER_NUMBER
npm install
npm start
```

The first run prints a pairing code (or QR if `BOT_NUMBER` is empty). Later starts reconnect automatically.

Run the test suite:

```bash
npm test
```

## Run on macOS

The login service `~/Library/LaunchAgents/com.whatsapp-gemini-bot.plist` starts the bot at login and restarts it after a crash. Don't also run `npm start` — two copies disconnect each other.

```bash
launchctl kickstart -k gui/$(id -u)/com.whatsapp-gemini-bot   # restart (e.g. after editing .env)
launchctl bootout gui/$(id -u)/com.whatsapp-gemini-bot        # stop until next login
tail data/bot.log                                             # view logs
```

To remove it permanently, stop it and delete the plist. If you move the folder, update the paths in the plist.

## Run on Android (Termux)

In Termux (from F-Droid):

```bash
pkg install nodejs-lts ffmpeg python
pip install yt-dlp
npm install
npm install --no-save @img/sharp-wasm32@<installed-sharp-version>
```

`sharp` has no native Android build, so repeat the last command after every `npm install`.

```bash
sh phone/bot          # start with auto-restart on crash
sh phone/bot status   # also: stop, restart, log, restore <file>
```

Only run the bot in **one** place at a time. To start automatically on reboot, install **Termux:Boot** from F-Droid, open it once, and copy `phone/boot` into `~/.termux/boot/`.

## Commands

Send `/help` in WhatsApp for the interactive category menu (lines formatted for phone screens):

- `/help tools` — `/pdf` (`/pdf3` takes only the last 3 minutes), `/rename`, `/compress`, `/resize`, `/ocr`, `/qr`, `/readqr`, `/transcribe`, `/tldr`
- `/help media` — `/sticker`, `/image`, `/download`, `/audio`, `/sound`, `/song`, `/flac`, `/alac`, `/steal`, and in weeb mode `/kiss`, `/hug`, `/pat`, `/punch`, `/kick`, `/slap`, `/bonk`, `/cuddle`, `/bite`, `/cry`, `/blush`, `/wave`
- `/help fun` — `/quote`, `/ship`, `/couple`, `/lore`, `/top`, `/recap`, `/afk`, `/pick`, `/poll`, `/info`, `/profile`, `/marry`, `/divorce`, `/snipe`, `/ping`
- `/help games` — `/hangman`, `/flag`, `/pokeguess`, `/zoom`, `/closest`, `/math`, `/cancel`, `/wins`, `/whosaid`, `/bomb` / `/fuse`, `/act`, `/wyr`, `/daily`, `/bet`, `/rob`, `/coins`, `/rich`, `/shop`, `/rules`
- `/help cards` — `/card`, `/deck`, `/pack`, `/claim`, `/stones`
- `/help poke` — `/poke`, `/poke team`, `/poke battle`, `/poke trade`
- `/help admin` — `/add`, `/remove`, `/warn`, `/unwarn`, `/promote`, `/demote`, `/mute`, `/unmute`, `/tagall`, `/delete`, `/language`, `/ai`, `/welcome` (`/kick` is an anime sticker, `/remove` takes someone out of the group)
- `/help owner` — `/register`, `/unregister`, `/registered`, `/groups`, `/group g1` (info and modes of any group, from DM), `/update`, `/backup`, `/health`, `/newyear` *(owner only)*
- `/help all` — prints every public category at once

Mistyped commands get a closest-match suggestion automatically.

## Updates, Backups & Monitoring

- **`/update`** (owner DM): downloads the latest commit from `package.json`'s `repository` (`entr0py-y/MilkBot`), verifies syntax and module loading, swaps code in place, restarts, and edits the *"ok im back"* message with a short *what's new* changelog from the commit message. Under `phone/bot`, a version that crashes before connecting rolls back automatically. Dependency changes require a manual install.
- **`/backup`** (owner DM): coins, settings, and `/lore` are backed up daily to `data/backups/` (kept 7 days) and sent on Sunday evenings. Backups never include the WhatsApp login, API keys, or other messages. Restore with `sh phone/bot restore <file>`.
- **`/health`** (owner DM): checks WhatsApp connection, AI models, `yt-dlp`, `ffmpeg`, disk space, backups, updates, send volume, and recent errors. Errors and crashes trigger rate-limited owner DMs (max once per 6 hours per issue).

## Environment Variables

See [.env.example](.env.example) for the full list:

| Variable | Purpose |
| --- | --- |
| `GEMINI_API_KEY` | Required primary AI key from Google AI Studio. |
| `NVIDIA_API_KEY` | Optional backup text model & group-reply classifier (Nemotron). |
| `BOT_NUMBER` | Bot phone number (country code + digits) for pairing-code login. |
| `OWNER_NUMBER` | Owner phone number (country code + digits) with full admin access. |
| `GOOGLE_SEARCH` | `on` enables web search for Gemini (needs a paid key). |
| `SONGS` | `on` enables `/song` and name-based `/flac`/`/alac` search (off by default → replies *in development 🚧*). |
| `MUSIC_COUNTRY` | Apple Music catalogue country code (default: `IN`). |
| `STICKER_PACK` / `STICKER_MAKER` | EXIF pack and maker metadata on stickers. |

## Good to Know & Privacy

- **Opt-in groups:** the bot ignores groups until the owner sends `/register`, then welcomes the group with 5 starter commands. `/unregister` silences it and wipes that group's memory and activity stats.
- **Permissions:** `/register @someone`, `/register @all`, or tagging with `everyone on` controls access. Group admins can always use moderation commands, `/language`, `/ai`, and `/recap` without being registered.
- **AI toggle:** `/ai off` stops freeform AI chatting per group while keeping commands, games, and plain sticker requests working.
- **Weeb mode:** `/register weebmode=on` enables reaction stickers from `data/weeb/` (`stickers.json` + `.webp` files, not committed) and anime reaction stickers (made from GIFs fetched from public sites like `otakugifs.xyz`, `gifukai.com` and `nekos.best`).
- **Memory & data:** recent chat history lives in `data/memory.json` for 7 days (4 full exchanges + up to 20 shortened + optional non-private notes by Nemotron). Tag with `forget` to wipe it. View-once media is never read or forwarded.
- **Secrets:** `data/session.db` grants full access to the WhatsApp account and `.env` stores API keys — never commit or share either.
- **Third-party APIs:** `/readqr` sends the resized image to `api.qrserver.com` (avoid scanning secret/private QR codes). `/quote` uses Twemoji (CC-BY 4.0) and fonts in `fonts/` (SIL OFL). `/poke` and `/card` fetch metadata from PokéAPI and akabab's superhero-api for private fan use.
- **Song features:** when `SONGS=on`, `/song` returns Apple's 30s preview + a YouTube link (never rips copyrighted audio), and `/flac`/`/alac` only search shareable Internet Archive collections. Converting audio files you already own works regardless.
- **Rate limiting:** Baileys is an unofficial WhatsApp Web client. To reduce restriction risk, `src/pace.js` paces outbound messages (~1.5s apart after short bursts, ~720/hour cap) and pauses cold DMs if WhatsApp warns the number.
