# WhatsApp Gemini bot

Tag the bot's number in a WhatsApp group, or message it privately, to chat, turn a photo, GIF or video into a sticker, add a song or meme sound to a sticker, download photos and videos from links like Instagram posts and YouTube Shorts (videos up to 2 minutes), or send polls.

## Run

Needs Node 22.13+, ffmpeg and yt-dlp (`brew install ffmpeg yt-dlp`). Instagram changes often, so if reels stop working, run `brew upgrade yt-dlp`.

    cp .env.example .env   # then fill it in
    npm install
    npm start

The first start prints a pairing code. Later starts reconnect by themselves. The bot only answers while this is running and the computer is awake.

Send the bot `help` for the list of commands.

## Start with the Mac

The login service `~/Library/LaunchAgents/com.whatsapp-gemini-bot.plist` starts the bot at login and restarts it after a crash. Don't also run `npm start`: two copies disconnect each other.

    launchctl kickstart -k gui/$(id -u)/com.whatsapp-gemini-bot   # restart, e.g. after editing .env
    launchctl bootout gui/$(id -u)/com.whatsapp-gemini-bot        # stop until the next login
    tail data/bot.log                                             # see what it is doing

To remove it for good, stop it and delete the plist. If you move this folder, update the paths in the plist.

## Run on an Android phone

In Termux (from F-Droid): `pkg install nodejs-lts ffmpeg python`, `pip install yt-dlp`, then `npm install` and `npm install --no-save @img/sharp-wasm32@<the installed sharp version>`, because sharp has no Android build. Repeat that last step after every `npm install`.

`sh phone/bot` starts the bot and restarts it after a crash. It also takes `stop`, `restart`, `status` and `log`. Run the bot in one place only: two copies of the same WhatsApp login disconnect each other.

To start the bot when the phone turns on, install Termux:Boot from F-Droid, open it once, and copy `phone/boot` to `~/.termux/boot/`.

## Updates and backups

The owner can send `/update` in the bot's private chat. The bot downloads the newest version from the repo in `package.json`, checks that it loads, and restarts into it. With `phone/bot`, a version that crashes before it connects is replaced by the one before. A version with other libraries has to be installed by hand.

Coins and settings are copied to `data/backups` every day, for a week, and sent to the owner's private chat on Sunday evening, or with `/backup`. The copies hold the phone numbers of registered people, and the lines saved with `/lore`, but never the WhatsApp login, the keys or any other messages. `sh phone/bot restore <file>` puts one back.

## Commands

`/sticker`, `/download`, `/audio`, `/song`, `/sound`, `/flac`, `/alac`, `/image`, `/pdf`, `/qr`, `/poll`, `/pick`, `/quote`, `/ship`, `/couple`, `/lore`, `/top`, `/afk`, `/hangman`, `/act`, `/wyr`, `/flag`, `/whosaid`, `/bomb`, `/poke`, `/card`, `/deck`, `/stones`, `/coins`, `/daily`, `/bet`, `/rob`, `/rich`, `/rules`, `/recap`, `/delete`, `/tagall`, `/info` and `/ping` work without a tag, for people who may use the bot. `/help` explains them, and a mistyped one gets the closest one suggested. Only `/quote`, saving with `/lore`, and odd answers in `/bomb` ask the AI. The owner and the group's admins also have `/add`, `/remove`, `/warn`, `/unwarn`, `/promote`, `/demote`, `/mute` and `/unmute`. The AI cannot reach these, and they never touch the owner. Deleting other people's messages needs the bot to be a group admin, and the person asking to be the owner or an admin.

## Weeb mode

`/register weebmode=on` in a group or private chat makes the bot answer goodbyes with a sticker, and now and then follow a line of text with one that fits. There are always at least three plain replies in between. The stickers are in `data/weeb`, which is not in this repo: `stickers.json` maps each name to what it shows and when it fits, like `"sleeping-kitten": "fast asleep in bed. good night"`, next to `sleeping-kitten.webp`. Gemini picks by description. Write `"after-bath": { "topic": "bath", "when": "..." }` for one that should only be used when its topic comes up. Restart the bot after changing them.

## Good to know

- In groups the bot is silent until the owner sends `/register` there. Then it says hello, with five commands to try. `/unregister` silences it again.
- `/language hinglish` or `/language english` sets the language of a chat, and `/language off` goes back to English. In a group that takes an admin or the owner. `/unregister hinglish` and `/unregister weebmode` undo only that setting.
- The owner is the bot's own account plus `OWNER_NUMBER` in `.env`. Others can use the bot once the owner sends `/register @someone` or `/register @all`, or tags the bot with `everyone on` in a group.
- In a private chat, the owner number and registered people don't need to tag the bot. Everyone else is ignored.
- In groups the AI also gets the sender's WhatsApp name. The last exchanges of each chat are kept in `data/memory.json` for a week: 4 as they were, and up to 20 older ones shortened. When there are more, Nemotron turns the oldest ones into short notes about people, like who plays the drums, and is told to leave out anything private. At most 12 per chat, for 60 days, and none without an NVIDIA key. Tag the bot with `forget` to delete all of it. Unregistering a group does that too.
- For `/top`, the bot counts how many messages each person sends per day in registered groups, and keeps their WhatsApp name with it, in `data/activity.json`. It never saves what they say there. Counts are kept for a week and deleted when the group is unregistered.
- Coins are play money, separate for each group, kept in `data/coins.json`. Everyone starts with 100. `/hangman`, `/flag`, `/whosaid`, `/act`, `/wyr` and `/bomb` pay a person at most 200 a day in each group. `/daily`, `/bet` and `/rob` don't count towards that. `/rules` lists all the limits. A person can send 5 commands in 30 seconds, admins 12 mod commands, and the owner has no limit. They can't be bought or cashed in.
- A sticker sent to the bot gets a sticker back, at most once every 5 seconds per chat. The others in a burst are ignored.
- `/register card`, or `/r card`, turns on hero cards in a group. While people are talking, a hero shows up every 10 to 15 minutes, at random, without a name, and the first to say who it is, like `/claim spiderman`, gets the card. Small typos are fine. It stops after 45 minutes of silence. Everyone in that group can play, registered or not. `/card` shows someone's whole collection as a picture, and `/deck` the 6 cards they chose to show off. Numbers and pictures come from akabab's superhero-api. Pictures are fetched when a hero first shows up and kept in `data/heroes/`, collections in `data/cards.json`. The characters belong to their owners; this is a fan project for private chats.
- `/pack` buys 3 cards for 200 coins, at most 3 times a day. One of them always has 3 stars or more.
- On New Year's Eve the bot counts down in active groups, and at midnight it hands out awards and sends a 6 star hero. By the clock of the device it runs on. `/recap off` also turns this off, and the owner can see it beforehand with `/newyear`.
- `/stones` are the achievements of the whole bot: 36 of them, for cards, coins, games, journeys and chatting. The bot says when someone earns one. They are kept in `data/stones.json`, together with counts like how many messages someone sent, but never what they say.
- `/poke` is a monster catching game in the style of the third generation, played by texting numbers. Only the rules and ids are in this repo. Names, stats, moves and sprites come from [PokéAPI](https://pokeapi.co) and are kept in `data/poke/`, and journeys in `data/poke.json`. It's a fan project for private chats, not connected to Nintendo or The Pokémon Company.
- `/whosaid` posts a message someone wrote in the last two days, and the group guesses who it was. It uses the texts `/quote` keeps in memory, and lines saved with `/lore`, which are all there is right after a restart. Messages have to be at least 30 minutes old. Deleted messages, links, tags, long numbers and serious topics are left out. No AI.
- `/act` is charades: the bot sends someone a movie, game or show in private, and they act it out in the group with nothing but emojis. `/act hero`, `food`, `job` and `animal` work too. The names come from `src/things.js`, so there is no AI.
- `/wyr` asks someone a would you rather in private, and then their friends guess what they picked. The questions are in `src/content.js`.
- `/lore`, as a reply, saves a message for good, in `data/lore.json`. On its own it brings back a random one. This is the only place where the bot keeps what people write, and only when someone asks for it. The AI checks first if it's fit to be kept, like for `/quote`. Whoever wrote a line can take it out with `/lore delete` and its number, registered or not, and so can whoever saved it and the admins. Deleting or editing the message itself takes it out too.
- `/bomb` is hot potato with words, for 2 to 8 people, or against the bot with `/bomb me` or by replying "play with me" to it. `/fuse` is the same. The categories and what counts are in `src/things.js`. Only for things nobody can list completely, like movies, an answer that isn't there is checked by the AI, at most 3 times per turn.
- When the owner tags the bot with `play fuse with me`, it plays `#fuse`, a word game some other WhatsApp bots have. It joins the open game with a reaction, or starts one, and answers when it's tagged. For categories that aren't in `src/things.js` it asks the AI, which then gets the category and the short answers of the game. `stop playing fuse` ends it.
- For now, `/song`, and `/flac` and `/alac` with the name of a song, only answer that they're in development. `SONGS=on` in `.env` turns them on. Converting audio works either way.
- `/song` asks YouTube Music and YouTube which song is meant, then sends Apple's 30 second preview of it and a link to the whole song on YouTube. Songs are never downloaded from there. When Myinstants doesn't have a `/sound`, a sound effect of up to 20 seconds from YouTube is used.
- `/flac` sends whole songs that may be shared, from the Internet Archive: concerts of bands that allow it, netlabels that release under Creative Commons, and classical recordings made to be free. Anyone can upload something there and call it free, so a license isn't enough: only those collections, and a few releases checked by hand, are used. `/alac` sends the same as Apple Lossless. As a reply to an audio file, a voice note or a video, both convert it instead. Files are capped at 50 MB, sent as documents so WhatsApp doesn't compress them, and handled one at a time in the background.
- While `/hangman` is on, single letters from people who may use the bot count as guesses, without a tag. A game ends after 15 quiet minutes.
- The AI tends to copy the language of the chat. In English chats it gets a reminder with each message, its own Hinglish lines are left out of its memory, and a reply that still comes out in Hinglish is rewritten before it's sent.
- On Sundays at 8 PM the bot posts a recap in groups that were active enough: who wrote the most, who is the richest, and who barely wrote. Admins can turn it off with `/recap off`.
- `/pdf` puts the photos someone sent in the last 10 minutes on A4 pages, at most 20. Until then the bot only remembers where to find them, in memory. `/pdf` and `/qr` run on the device, without AI.
- `/quote` draws a message as a picture, or with `/quote sticker` as a sticker. It's drawn from the text, so it's not a real screenshot. To catch faked quotes, the bot compares it with the message it saw itself, and says below the picture whether they match. For that, it keeps the texts of registered groups in memory for up to two days. They are never written to disk, unless someone saves one with `/lore`. Emojis are from [Twemoji](https://github.com/jdecked/twemoji), licensed under CC-BY 4.0.
- Before that, `/quote` asks the AI if the message is fit to be passed around, Nemotron if there is an NVIDIA key. Swearing is fine. Sexual, hateful or cruel messages, jokes about tragedies and private details are refused with a reason. To help it with local slang, `data/quote-words.json` can list example words, as `{ "fine": [...], "cruel": [...] }`. It's not in this repo, and optional.
- `/afk` works per group. The bot answers whoever tags or replies to someone who is away, at most every 2 minutes, and stops once they text again.
- Plain sticker requests ("make it a sticker", "write MONDAY on it") are handled on the device, without AI.
- Other messages that call the bot go to Gemini, with whatever they reply to. With an NVIDIA key, Nemotron on NVIDIA's API checks who untagged group replies are for, and answers text when Gemini is at its limit. View-once media is never sent.
- `data/session.db` gives full access to the WhatsApp account and `.env` holds the API key. Don't share either.
- Photos on X are looked up through vxtwitter.com, which gets the number of the post. Instagram, Pinterest and videos are read directly, without any account.
- Sticker sounds are at most 10 seconds, which is WhatsApp's limit. Songs are cut from 30 second previews from Apple's public search, and meme sounds come from Myinstants. They belong to their owners, so keep it to private chats.
- The bot uses Baileys, an unofficial WhatsApp library. WhatsApp can restrict accounts that use one, and doesn't say how much is too much. So the bot only sends a few answers at once, then one every 1.5 seconds, and in the long run at most about 720 an hour (`src/pace.js`). When a group wants more than that, it says so once and ignores the rest for a few seconds, apart from the owner and mod commands. When WhatsApp limits the number, the bot stops texting people who never wrote to it. These numbers are careful guesses, not a guarantee.
- `/health`, in the owner's private chat, checks the connection, the AI, downloads, storage, the last backup and updates. When something breaks, the owner gets a private message with the reason and what helps, at most once in 6 hours for the same thing. Also after a crash, or when the bot was off for more than 5 minutes without being stopped. What broke in the last day is in `data/trouble.json`.
- Text on pictures uses the Anton, Baloo 2, Roboto and Noto Sans Devanagari fonts in `fonts/`, all under the SIL Open Font License.
