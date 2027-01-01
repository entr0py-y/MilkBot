# MilkBot

Self-hosted WhatsApp AI and media automation bot built in Node.js (6 runtime dependencies), designed to run 24/7 on a Mac or an Android phone via Termux.

Tag the bot in a registered group or message it in DM to chat, build and compress PDFs, resize images, OCR text, scan QR codes, transcribe voice notes, make stickers with sound, download media, run group moderation, and play multiplayer mini-games.

## Highlights

| Area | What it does |
| --- | --- |
| **Multi-model AI** | Primary/backup failover (Gemini → NVIDIA) with tool calling, per-model rate-limit cooldowns, sliding-window chat memory with background user-note summarization, prompt-leak guards, and per-group `/ai on` / `/ai off` toggle. |
| **PDF & Image Tools** | Pure-JS photo-to-PDF generator (`/pdf`), lossless filename editor (`/rename`), embedded-JPEG PDF compressor with `xref` rebuilding (`/compress`), byte-budget image resizer (`/resize 200kb`, `800x600`), OCR (`/ocr`), QR generate/read (`/qr`, `/readqr`), and voice-note transcription (`/transcribe`). |
| **Media & Stickers** | Photo/GIF/video → WebP stickers with optional captions & audio (`/sticker`), changed stickers (`/invert` colours, `/reverse` a moving one, `/dead` for black and white with two 💔; a photo stays a photo, and gets three), sticker → image (`/image`), link downloads (`/download`), video → audio (`/audio`), meme sounds (`/sound`), text to voice note (`/say`), sending a message or file to another device (`/copify`), repacked stickers (`/steal`), and 12 anime reaction GIFs (`/hug`, `/slap`, `/kick`, ... in weeb mode). |
| **Songs** | `/song` downloads the whole song as a 320 kbps MP3, `/flac` sends a verified FLAC from NetEase and falls back to YouTube's MP3, `/alac` turns a FLAC (replied to, or a song by name) into ALAC as a document, checked to be the same sample for sample, and `/sound` keeps giving 10-second clips and meme effects. |
| **Games & Economy** | One game at a time per group (`/cancel` ends it): `/hangman`, `/flag`, `/pokeguess`, `/zoom`, `/closest`, `/math` and `/scramble` (races people join with a reaction), `/bomb` / `/fuse`, `/wyr`, `/penalty` (a shootout, corners picked in DM), `/horse` (five horses, backers of the winner split the pot), `/imposter` (everyone gets the same word in DM except one person, then clues and a vote in a WhatsApp poll), `/ttt @someone` (tic tac toe, the board comes as a sticker), `/roulette 1000` (Russian roulette: everyone puts in the same bet, the last one alive takes the pot, and running away gives half back), `/crash 1000` (a multiplier climbs, and everyone has to text *out* before it crashes), `/taboo` (a secret word for an hour, the first to say it pays a fine; runs next to other games), `/draw` (everyone draws a word on `milk.sylk.monster/draw` from a private link, then the group guesses the drawings one by one; needs `LIVE_URL` and the page in `site/` deployed), `/survive` (a made-up disaster, everyone texts the bot a plan in DM, and the AI decides who lives and how), `/poke` (Gen-3-style RPG backed by PokéAPI, played in the bot's DM; battles and trades with friends stay in the group, which also gets a post for gym badges, legendary catches and Pokédex milestones), 38 achievements (`/stones`, the newest 3 as stamps on `/profile`), XP and milk-themed ranks from 🍼 Sippy to 👑 Milk Lord (`/xp`, shown on `/profile`; worked out from what the bot already counted, so past usage counts), global leaderboards across every group (`/lb xp`, `/lb coins`, `/lb stones`, `/lb messages`, `/lb givers`, `/lb thieves`, `/lb losers`, `/lb wins`, or one game like `/lb hangman`), and shortcuts `/s` sticker, `/m` song, `/d` download, `/p` profile, and per-group play coins (`/daily`, `/bet 500 up` up-or-down with an arrow sticker, `/dice` higher-or-lower once a day, `/job` (a small task every 5 minutes: find the thief, mixed up words, codes, riddles, sums), `/rob`, `/duel @someone 1000`, `/bounty @someone 1000` (coins on someone's head, for whoever beats them in a game), `/beg` when broke, `/loan 1000` (borrow from the bank for 3 days at 20%; the limit grows from 1000 to 5000 with every loan paid in time, and whoever doesn't pay gets a visit), a weekly `/lottery` drawn Sundays at 10 pm with five winners (40/25/15/12/8%) that a quarter of lost bets feed, `/match` bets on real football matches (paid by the bookmaker's price ESPN shows, settled by itself after full time); only the first 3 games a day pay coins and any more are just for fun; races pay up to double with more players). |
| **Group & Moderation** | Admin-only `/add`, `/remove`, `/warn`, `/unwarn`, `/promote`, `/demote`, `/mute`, `/unmute`, `/tagall`, `/delete`, `/language` (`english` / `hinglish`), `/welcome`, `/poll`, `/afk`, `/lore`, `/quote`. |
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

Send `/help` in WhatsApp for the menu: the categories, each with its emoji. `/help <command>` shows that command and related ones (`/help s` works too), `/help <word>` searches every page (`/help photo`), and asking the bot "how do i…" in chat gets the right command. Lines are formatted for phone screens:

- `/help tools` — `/remind 8pm book tickets` (tags you then; as a reply it brings you back to that message), `/reminders`, `/ask` (a question about a photo, PDF or message), `/translate` (to English, or `/translate spanish`), `/weather delhi`, `/pdf` (`/pdf3` takes only the last 3 minutes), `/strip`, `/compress`, `/resize`, `/ocr`, `/qr`, `/transcribe`, `/tldr`, `/catchup` (what you missed since your last message, or `/catchup 3h`)
- `/help media` — `/sticker`, `/download`, `/audio`, `/song`, `/flac`, `/alac`, `/sound`, `/say`, `/copify`, `/steal`, `/invert`, `/reverse`, `/dead`, and in weeb mode `/kiss`, `/hug`, `/pat`, `/punch`, `/kick`, `/slap`, `/bonk`, `/cuddle`, `/bite`, `/cry`, `/blush`, `/wave`
- `/help fun` — `/quote`, `/ship`, `/lore`, `/week`, `/bday`, `/wanted`, `/tomato 3 @someone` (1 to 9 tomatoes smashing on their photo, as a moving sticker), `/shame` (the same as a GIF, with a few words), `/afk`, `/pick`, `/flip`, `/poll`, `/profile`, `/marry`, `/divorce`, `/snipe`, `/roast`, `/score` (football)
- `/help games` — `/hangman`, `/flag`, `/pokeguess`, `/zoom`, `/closest`, `/math`, `/scramble`, `/bomb` / `/fuse`, `/wyr`, `/imposter`, `/ttt`, `/penalty`, `/horse`, `/roulette`, `/crash`, `/taboo`, `/draw`, `/survive`, `/cancel`, `/rules`
- `/help coins` — `/daily`, `/bet`, `/dice`, `/job`, `/rob`, `/duel`, `/bounty`, `/horse`, `/roulette`, `/crash`, `/ticket` / `/lottery`, `/match`, `/beg`, `/loan`, `/give`, `/coins` `/log` (coin statement, in dm), `/items` (power-ups: rob shield, guard dog, crowbar, mask, lucky charm, insurance, a vest for `/roulette`, a parachute for `/crash`; one robbery never moves more than 2000, or 3000 with the crowbar), `/shop`, `/lb`, `/stats`
- `/help stones` — `/stones`
- `/help poke` — `/poke` (in the bot's DM; in a group it links there), `/poke team`, `/poke battle`, `/poke trade` (in a group)
- `/help admin` — `/add`, `/remove`, `/warn`, `/unwarn`, `/promote`, `/demote`, `/mute`, `/unmute`, `/tagall`, `/delete`, `/language`, `/ai`, `/welcome` (`/kick` is an anime sticker, `/remove` takes someone out of the group)
- `/help owner` — `/register`, `/unregister`, `/registered`, `/groups`, `/group g1` (info and modes of any group, from DM), `/update`, `/vibecode` (builds a feature through T3 Code), `/backup`, `/mod` (link to the mod page), `/health` *(owner only)*
- `/help more` — `/pdf3`, `/rename`, `/image`, `/info` (also `/ping`), `/globalstat` (users, groups, commands and more across the whole bot, without names), `/credits` (where the art, fonts, emojis, GIFs and sounds come from, with links)
- `/help all` — prints every public category at once

Mistyped commands get a closest-match suggestion automatically.

## Updates, Backups & Monitoring

- **`/update`** (owner DM): downloads the latest commit from `package.json`'s `repository` (`entr0py-y/MilkBot`), verifies syntax and module loading, swaps code in place, and restarts. Chats only see that it's updating and then that it's back; a short *what's new* changelog from the commit message goes to the owner's DM. Under `phone/bot`, a version that crashes before connecting rolls back automatically. Dependency changes require a manual install.
- **`/backup`** (owner DM): coins, the lottery, settings, and `/lore` are backed up daily to `data/backups/` (kept 7 days) and sent on Sunday evenings. Backups never include the WhatsApp login, API keys, or other messages. Restore with `sh phone/bot restore <file>`.
- **`/vibecode <idea>`** (owner's own number only): goes through the live site (`site/api/vibe.js`) to a signed T3 Code webhook on the owner's computer. An agent there answers with a time estimate, builds and tests it, pushes, and the bot updates itself. The site needs `VIBE_HOOK_URL`, `VIBE_HOOK_SECRET` and `VIBE_TOKEN`; the computer keeps `{ url, token }` in `~/.config/milkbot/vibe.json` for `scripts/vibe.js`.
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
| `SONGS` | `off` turns songs off everywhere (`/song`, `/flac`, and the AI's song tool). On by default. |
| `MUSIC_COUNTRY` | Apple Music catalogue country code (default: `IN`). |
| `STICKER_PACK` / `STICKER_MAKER` | EXIF pack and maker metadata on stickers. |

## Good to Know & Privacy

- **Opt-in groups:** the bot ignores groups until the owner sends `/register`, then welcomes the group with 5 starter commands. `/unregister` silences it and wipes that group's memory and activity stats.
- **Permissions:** `/register @someone`, `/register @all`, or tagging with `everyone on` controls access. Group admins can always use moderation commands, `/language` and `/ai` without being registered.
- **AI toggle:** `/ai off` stops freeform AI chatting per group while keeping commands, games, and plain sticker requests working.
- **Weeb mode:** `/register weebmode=on` enables reaction stickers from `data/weeb/` (`stickers.json` + `.webp` files, not committed) and anime reaction stickers (made from GIFs fetched from public sites like `otakugifs.xyz`, `gifukai.com` and `nekos.best`).
- **Memory & data:** recent chat history lives in `data/memory.json` for 7 days (4 full exchanges + up to 20 shortened + optional non-private notes by Nemotron). Tag with `forget` to wipe it. For `/snipe`, `/catchup`, `/quote` and `/lore`, the text of the last 6,000 messages in registered groups is kept only in RAM, for 2 days at most, and dropped on a restart or `/unregister`. `data/private.json` lists the ids of people who wrote to the bot in DM (never what they wrote), so `/imposter` only sends words to them. `data/reminders.json` holds the reminders still to come; of a message someone replied to, only its id. View-once media is never read or forwarded.
- **Secrets:** `data/session.db` grants full access to the WhatsApp account and `.env` stores API keys — never commit or share either.
- **Third-party APIs:** `/weather` uses Open-Meteo (free for non-commercial use, no key) and sends it only the place's name and coordinates. `/quote` uses Twemoji (CC-BY 4.0) and fonts in `fonts/` (SIL OFL). `/poke` fetches metadata from PokéAPI for private fan use.
- **Copify:** reply to any message with `/copify` and it goes to [copify.sylk.monster](https://copify.sylk.monster) (text, photos, videos, stickers, audio and files up to 50 MB; never view-once). The bot answers with the code and a QR code. A code works once, for 10 minutes, and isn't encrypted, so anyone who types it in first gets the content.
- **Voice and scores:** `/say` uses Gemini's voice models with the same API key. `/score` reads ESPN's public scoreboard, which needs no key, for one team, one league or whatever is on now. `/roast` gives the AI a message count and rank, a coin balance and whatever was typed or replied to, but no name or number of its own.
- **Links:** `/download` and `/audio` only open known sites (Instagram, YouTube, TikTok, X, Facebook, Reddit, Pinterest, Snapchat, Vimeo, Dailymotion, Twitch, Streamable, Bluesky, Tumblr and LinkedIn), so nobody can use a link of their own to see the phone's address.
- **Waiting:** `/song`, `/flac`, `/download` and `/audio` with a link say how long they usually take, averaged over the last 10 that worked. In one chat they queue among themselves, so the other commands don't wait behind a download.
- **Songs:** `/song` reads the song from a YouTube Music search (the right recording, not a cover or lofi edit), then gets the full track — NetEase's own 320 kbps MP3 when it has that very recording, otherwise with `yt-dlp`. `/flac` sends NetEase's own FLAC, tags kept. NetEase is asked through the public website `ncm.squid.wtf`, which needs no key; a result only counts when its name, singer and length match and it isn't a cover or remix, so a doubtful one becomes an MP3 and not a wrong song. NetEase is slow on a single connection, so its files are downloaded in four parts at once. Whenever there is no FLAC to send, `/flac` says why and sends YouTube's MP3, marked as not lossless. The last lossless file is kept in the temp folder for 15 minutes, so asking for it again skips the download. YouTube cuts off about a third of the links `yt-dlp` gets on its own after the first megabyte, so a refused download goes again with Node, which gets whole ones (the script for that comes from yt-dlp's GitHub, once). `yt-dlp` still gets blocked on some networks and needs keeping up to date (`pip install -U yt-dlp`).
- **Rate limiting:** Baileys is an unofficial WhatsApp Web client. To reduce restriction risk, `src/pace.js` paces outbound messages (~1.5s apart after short bursts, ~720/hour cap) and pauses cold DMs if WhatsApp warns the number.

### Live page

`site/` is a small Vercel project (live at milk.sylk.monster): the bot posts a snapshot to `/api/push` (with `LIVE_TOKEN`) within a few seconds of something changing and at least once a minute, it's kept in Upstash Redis, and the page asks `/api/stats` every 5 seconds while someone is looking. It opens on whoever leads the chosen leaderboard, and shows every global leaderboard with how far each person is behind the next, the weekly lottery pot, totals, most-used commands, the milk ranks, and the bot's health. Tapping a name follows it on every board (kept only in that browser), and links like `/#coins` open one board. `site/common.js` repeats the ranks from `src/xp.js`; a test fails when they differ. Only the names people give themselves and counts are sent, never numbers, group names or messages. Set `LIVE_URL` and `LIVE_TOKEN` in `.env` to turn it on.

Every `/profile` also links that person's own page (`/p/<random code>`): rank, XP and where it came from, game wins and stones. The leaderboard page never lists or links them, so only whoever has the link sees it.

#### Mod page

Pressing the M in the corner five times opens a page for the owner: change each group's settings, register or unregister groups, join one with its link (it's registered right away), and add or remove people. At the top, a meter shows how loaded the bot is (`src/load.js`): people waiting, how long answers take, how busy the phone is and how close sending is to its limit, whichever is fullest. It looks again every 15 seconds while the page is in use. It first asks for a 6-digit code, which the bot sends only to `OWNER_NUMBER` on WhatsApp.

The site can't reach a phone, so it only passes things on. The page puts what's asked in a list in Redis, the bot fetches it from `/api/inbox` (every 20 seconds, or every 1 to 3 seconds while someone is signed in), does it, and hands back the answer, which is kept for a minute at most. Codes and sign-ins are made and checked in the bot (`src/portal.js`), and are signed with `LIVE_TOKEN` so the site turns away anything made up.

- A code works once, for 5 minutes and 5 tries, only in the browser that asked. At most 3 an hour per visitor and 6 a day.
- `/mod` in the owner's DM answers with a link that signs in without a code. It works once, for 10 minutes, and doesn't count toward those limits, so strangers asking for codes can't lock the owner out.
- The site turns away floods from its own memory (`site/api/_limit.js`) and reuses the last database answer for 3 seconds, so spam costs almost no Redis requests.
- A sign-in ends after an hour without doing anything, after 12 hours, when the tab is closed, or when the bot restarts.
- The bot joins at most 5 groups an hour with links, because WhatsApp bans numbers that join too many.
