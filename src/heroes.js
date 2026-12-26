const PICTURES = {
  a: 'https://cdn.jsdelivr.net/gh/akabab/superhero-api@0.3.0/api/images/lg/',
  w: 'https://static.wikia.nocookie.net/'
}

/**
 * Who can turn up: number, name, stars, and brains, strength, speed, toughness, power and fighting out of 100.
 * Stars go by how famous they are. The last part says where the picture is, which is only fetched when it's needed.
 * Numbers are what people's collections are saved under, so they never change: new heroes go at the end with the next one.
 * Numbers and pictures come from akabab's superhero-api, apart from one that was missing there.
 */
const ROSTER = {
  'Marvel': `
1|A-Bomb|1|38 100 17 80 24 64|a:1-a-bomb.jpg
2|Absorbing Man|1|38 80 25 100 98 64|a:6-absorbing-man.jpg
3|Blob|1|10 83 23 95 28 72|a:119-blob.jpg
4|Chamber|1|50 10 20 80 57 64|a:169-chamber.jpg
5|Cloak|1|63 10 47 64 100 56|a:180-cloak.jpg
6|Dagger|1|63 10 35 42 52 70|a:198-dagger.jpg
7|Dazzler|1|63 10 33 60 100 55|a:211-dazzler.jpg
8|Klaw|1|63 38 33 100 62 60|a:392-klaw.jpg
9|Living Brain|1|75 53 35 56 31 28|a:409-living-brain.jpg
10|Multiple Man|1|63 11 23 70 28 62|a:478-multiple-man.jpg
11|Swarm|1|75 18 50 90 38 35|a:646-swarm.jpg
12|Tigra|1|63 32 53 38 33 90|a:667-tigra.jpg
13|Walrus|1|50 28 8 50 11 20|a:702-walrus.jpg
14|Wonder Man|1|75 100 53 90 64 64|a:719-wonder-man.jpg
15|Blizzard|1|38 10 27 42 47 56|a:118-blizzard-ii.jpg
16|Archangel|2|63 13 58 64 35 42|a:40-archangel.jpg
17|Bishop|2|63 14 23 75 100 65|a:92-bishop.jpg
18|Jubilee|2|56 8 22 20 66 90|a:372-jubilee.jpg
19|Shadowcat|2|88 8 21 25 69 70|a:586-shadowcat.jpg
20|Banshee|2|50 10 58 40 63 70|a:61-banshee.jpg
21|Havok|2|63 10 25 60 71 45|a:311-havok.jpg
22|Polaris|2|63 73 42 50 100 45|a:523-polaris.jpg
23|Toad|2|50 34 58 56 70 28|a:670-toad.jpg
24|Pyro|2|38 10 12 14 54 28|a:532-pyro.jpg
25|Mister Sinister|2|100 48 46 90 100 50|a:460-mister-sinister.jpg
26|MODOK|2|100 18 25 25 79 15|a:463-modok.jpg
27|Mandarin|2|100 28 23 28 100 95|a:430-mandarin.jpg
28|Leader|2|100 10 12 14 59 42|a:401-leader.jpg
29|Red Hulk|2|50 100 47 85 82 75|a:547-red-hulk.jpg
30|Beta Ray Bill|2|63 80 35 95 100 84|a:79-beta-ray-bill.jpg
31|Nova|2|63 60 100 100 100 35|a:497-nova.jpg
32|Silk|2|75 48 71 70 71 65|a:595-silk.jpg
33|Scarlet Spider|2|75 53 60 74 46 56|a:577-scarlet-spider.jpg
34|Spider-Woman|2|56 42 42 60 68 70|a:623-spider-woman.jpg
35|Shocker|2|63 10 23 70 79 56|a:591-shocker.jpg
36|Scorpion|2|50 52 60 85 49 80|a:581-scorpion.jpg
37|Hercules|2|63 100 46 85 89 100|a:325-hercules.jpg
38|Sif|2|63 90 67 80 100 70|a:594-sif.jpg
39|Ares|2|75 82 35 80 84 100|a:43-ares.jpg
40|Crystal|2|63 16 12 14 61 56|a:191-crystal.jpg
41|Medusa|2|75 34 35 70 37 56|a:441-medusa.jpg
42|Mockingbird|2|75 31 38 20 48 95|a:462-mockingbird.jpg
43|Annihilus|2|75 80 47 56 59 64|a:29-annihilus.jpg
44|Mephisto|2|88 85 35 95 100 42|a:443-mephisto.jpg
45|Beyonder|2|100 100 100 100 100 84|a:80-beyonder.jpg
46|Living Tribunal|2|100 100 100 100 100 30|a:410-living-tribunal.jpg
47|Fin Fang Foom|2|50 81 23 100 75 70|a:256-fin-fang-foom.jpg
48|Man-Thing|2|50 32 8 100 100 40|a:428-man-thing.jpg
49|Cable|3|88 48 23 56 100 80|a:145-cable.jpg
50|Beast|3|94 48 38 60 43 85|a:75-beast.jpg
51|Iceman|3|63 32 53 100 100 64|a:339-iceman.jpg
52|Colossus|3|63 83 33 100 45 80|a:185-colossus.jpg
53|Juggernaut|3|44 100 42 100 85 70|a:374-juggernaut.jpg
54|Sabretooth|3|56 48 38 90 50 100|a:570-sabretooth.jpg
55|Psylocke|3|63 33 25 40 100 90|a:529-psylocke.jpg
56|Emma Frost|3|75 63 35 90 100 42|a:241-emma-frost.jpg
57|Elektra|3|63 11 30 28 59 100|a:238-elektra.jpg
58|Iron Fist|3|75 55 33 50 95 100|a:345-iron-fist.jpg
59|Luke Cage|3|50 63 29 95 44 70|a:416-luke-cage.jpg
60|Jessica Jones|3|56 44 50 70 18 55|a:361-jessica-jones.jpg
61|Nick Fury|3|75 11 23 42 25 100|a:489-nick-fury.jpg
62|Wasp|3|63 17 58 52 29 42|a:708-wasp.jpg
63|Mantis|3|63 8 33 80 100 80|a:431-mantis.jpg
64|Red Skull|3|75 10 12 14 19 80|a:550-red-skull.jpg
65|Odin|3|100 83 67 95 100 90|a:498-odin.jpg
66|Rhino|3|25 80 43 90 36 85|a:556-rhino.jpg
67|Lizard|3|50 51 27 70 63 56|a:412-lizard.jpg
68|Electro|3|69 10 50 56 67 64|a:237-electro.jpg
69|Mysterio|3|81 10 17 40 82 70|a:479-mysterio.jpg
70|Sandman|3|44 75 46 90 100 60|a:572-sandman.jpg
71|Vulture|3|75 22 42 25 26 30|a:701-vulture.jpg
72|Kraven the Hunter|3|63 32 35 42 25 85|a:395-kraven-the-hunter.jpg
73|Black Cat|3|75 16 33 10 23 70|a:99-black-cat.jpg
74|Black Bolt|3|75 67 100 84 100 56|a:96-black-bolt.jpg
75|Namor|3|69 95 58 70 73 85|a:481-namor.jpg
76|Dormammu|3|88 95 83 100 100 80|a:232-dormammu.jpg
77|Ego|3|88 80 83 99 71 28|a:235-ego.jpg
78|Abomination|3|63 80 53 90 62 95|a:4-abomination.jpg
79|Sentry|3|75 100 100 84 100 40|a:583-sentry.jpg
80|Taskmaster|3|75 12 50 20 63 100|a:653-taskmaster.jpg
81|Negasonic Teenage Warhead|3|50 7 8 10 45 35|a:488-negasonic-teenage-warhead.jpg
82|Domino|3|63 10 27 28 49 74|a:227-domino.jpg
83|Bullseye|3|50 11 25 70 20 70|a:141-bullseye.jpg
84|Kang|3|100 48 58 70 100 70|a:379-kang.jpg
85|Ant-Man|4|100 18 23 28 32 32|a:30-ant-man.jpg
86|Hawkeye|4|56 12 21 10 29 80|a:313-hawkeye.jpg
87|Vision|4|100 72 54 95 100 70|a:697-vision.jpg
88|War Machine|4|63 80 63 100 100 85|a:703-war-machine.jpg
89|Rocket Raccoon|4|50 5 23 28 28 64|a:566-rocket-raccoon.jpg
90|Star-Lord|4|69 20 33 50 25 70|a:630-star-lord.jpg
91|Gamora|4|75 85 42 85 53 100|a:275-gamora.jpg
92|Drax the Destroyer|4|56 80 25 85 46 65|a:234-drax-the-destroyer.jpg
93|Punisher|4|69 16 21 45 42 100|a:530-punisher.jpg
94|Green Goblin|4|100 48 38 60 48 50|a:299-green-goblin.jpg
95|Doctor Octopus|4|94 48 33 40 53 65|a:225-doctor-octopus.jpg
96|Carnage|4|63 63 70 84 88 90|a:162-carnage.jpg
97|Winter Soldier|4|56 32 35 65 60 84|a:714-winter-soldier.jpg
98|Falcon|4|38 13 50 28 22 64|a:251-falcon.jpg
99|Jean Grey|4|94 80 21 20 92 70|a:356-jean-grey.jpg
100|Cyclops|4|75 10 23 42 76 80|a:196-cyclops.jpg
101|Rogue|4|75 10 12 28 80 80|a:567-rogue.jpg
102|Gambit|4|63 10 23 28 55 84|a:274-gambit.jpg
103|Nightcrawler|4|50 10 47 14 76 80|a:490-nightcrawler.jpg
104|Mystique|4|75 12 23 64 64 74|a:480-mystique.jpg
105|Quicksilver|4|63 28 100 60 81 56|a:536-quicksilver.jpg
106|Silver Surfer|4|56 100 100 90 100 32|a:598-silver-surfer.jpg
107|Ultron|4|88 83 42 100 100 64|a:680-ultron.jpg
108|Moon Knight|4|50 36 23 42 28 75|a:470-moon-knight.jpg
109|Shang-Chi|4|63 12 30 50 29 100|a:587-shang-chi.jpg
110|She-Hulk|4|81 100 42 100 40 70|a:589-she-hulk.jpg
111|Thing|4|75 84 21 100 38 80|a:658-thing.jpg
112|Human Torch|4|63 11 63 70 87 42|a:333-human-torch.jpg
113|Mister Fantastic|4|100 10 18 70 33 64|a:456-mister-fantastic.jpg
114|Invisible Woman|4|88 10 27 85 93 56|a:344-invisible-woman.jpg
115|Blade|4|63 28 38 50 40 90|a:112-blade.jpg
116|Nebula|4|63 52 13 50 42 60|a:487-nebula.jpg
117|Hela|4|63 100 46 100 100 45|a:321-hela.jpg
118|Kingpin|4|75 18 25 40 13 70|a:391-kingpin.jpg
119|Apocalypse|4|100 100 33 100 100 60|a:35-apocalypse.jpg
120|X-23|4|75 24 42 100 55 95|a:723-x-23.jpg
121|Spider-Gwen|4|75 55 63 70 66 70|a:619-spider-gwen.jpg
122|One-Above-All|4|100 100 100 100 100 100|a:503-one-above-all.jpg
123|Black Panther|5|88 16 30 60 41 100|a:106-black-panther.jpg
124|Doctor Strange|5|100 10 12 84 100 60|a:226-doctor-strange.jpg
125|Black Widow|5|75 13 33 30 36 100|a:107-black-widow.jpg
126|Loki|5|88 63 46 85 100 60|a:414-loki.jpg
127|Scarlet Witch|5|100 10 29 70 100 80|a:579-scarlet-witch.jpg
128|Venom|5|75 57 65 84 86 84|a:687-venom.jpg
129|Magneto|5|88 80 27 84 91 80|a:423-magneto.jpg
130|Doctor Doom|5|100 32 20 100 100 84|a:222-doctor-doom.jpg
131|Ghost Rider|5|50 55 25 100 100 60|a:280-ghost-rider.jpg
132|Groot|5|75 85 33 70 100 64|a:303-groot.jpg
133|Professor X|5|100 8 12 14 100 32|a:527-professor-x.jpg
134|Daredevil|5|75 13 25 35 61 100|a:201-daredevil.jpg
135|Galactus|5|100 100 83 100 100 50|a:273-galactus.jpg
136|Storm|5|75 10 47 30 88 75|a:638-storm.jpg
137|Captain Marvel|5|84 88 71 95 100 90|a:157-captain-marvel.jpg
138|Spider-Man|6|90 55 67 75 74 85|a:620-spider-man.jpg
139|Iron Man|6|100 85 58 85 100 64|a:346-iron-man.jpg
140|Captain America|6|69 19 38 55 60 100|a:149-captain-america.jpg
141|Hulk|6|88 100 63 100 98 85|a:332-hulk.jpg
142|Thor|6|69 100 83 100 100 100|a:659-thor.jpg
143|Wolverine|6|63 32 50 100 89 100|a:717-wolverine.jpg
144|Deadpool|6|69 32 50 100 100 100|a:213-deadpool.jpg
145|Thanos|6|100 100 33 100 100 80|a:655-thanos.jpg
146|Miles Morales|5|74 56 64 62 76 78|w:marveldatabase/images/3/39/Miles_Morales_Spider-Man_Vol_3_1_Textless.jpg/revision/latest/scale-to-width-down/420`,
  'DC': `
147|Aquababy|1|10 16 12 14 37 14|a:36-aquababy.jpg
148|Amazo|1|63 100 83 100 100 100|a:20-amazo.jpg
149|Adam Strange|1|69 10 33 40 37 50|a:8-adam-strange.jpg
150|Elongated Man|1|75 10 33 90 44 40|a:240-elongated-man.jpg
151|Heat Wave|1|38 10 17 45 27 30|a:320-heat-wave.jpg
152|Clock King|1|75 10 17 10 7 40|a:181-clock-king.jpg
153|Azrael|1|63 18 17 20 35 80|a:58-azrael.jpg
154|Parademon|1|9 28 17 50 53 25|a:509-parademon.jpg
155|Plastique|1|50 10 23 28 60 42|a:521-plastique.jpg
156|Speedy|1|50 6 33 20 26 70|a:615-speedy.jpg
157|Hawk|1|38 38 35 95 43 42|a:312-hawk.jpg
158|Lightning Lad|1|38 10 23 28 60 42|a:407-lightning-lad.jpg
159|Brainiac 5|1|100 10 23 28 60 32|a:137-brainiac-5.jpg
160|Atom|2|88 10 33 45 40 60|a:53-atom-ii.jpg
161|Animal Man|2|56 48 47 85 73 80|a:28-animal-man.jpg
162|Black Lightning|2|50 11 53 28 70 75|a:103-black-lightning.jpg
163|Captain Atom|2|81 93 83 90 100 80|a:150-captain-atom.jpg
164|Deadman|2|50 10 33 100 100 42|a:212-deadman.jpg
165|Etrigan|2|50 85 17 100 100 50|a:246-etrigan.jpg
166|Huntress|2|69 10 23 28 34 95|a:334-huntress.jpg
167|Guy Gardner|2|38 90 53 64 100 64|a:305-guy-gardner.jpg
168|Kyle Rayner|2|69 90 50 60 100 60|a:397-kyle-rayner.jpg
169|Simon Baz|2|56 90 42 55 100 60|a:600-simon-baz.jpg
170|Jessica Cruz|2|56 90 46 50 100 55|a:360-jessica-cruz.jpg
171|Kilowog|2|81 90 53 42 100 80|a:388-kilowog.jpg
172|Killer Frost|2|88 10 13 35 59 30|a:387-killer-frost.jpg
173|Man-Bat|2|38 18 50 70 33 30|a:427-man-bat.jpg
174|Metallo|2|75 53 23 95 86 64|a:445-metallo.jpg
175|Mera|2|56 62 79 60 92 80|a:444-mera.jpg
176|Plastic Man|2|50 63 23 100 100 56|a:520-plastic-man.jpg
177|Question|2|81 14 27 35 20 80|a:535-question.jpg
178|Red Tornado|2|75 38 67 60 100 40|a:551-red-tornado.jpg
179|Rick Flag|2|88 11 23 28 19 95|a:557-rick-flag.jpg
180|Spectre|2|88 100 100 100 100 70|a:613-spectre.jpg
181|Steppenwolf|2|94 100 83 100 100 100|a:637-steppenwolf.jpg
182|Stargirl|2|63 80 25 90 87 55|a:633-stargirl.jpg
183|Vixen|2|50 38 50 50 62 25|a:699-vixen.jpg
184|Mister Mxyzptlk|2|100 85 100 100 100 50|a:459-mister-mxyzptlk.jpg
185|Superboy-Prime|2|94 100 100 100 100 85|a:642-superboy-prime.jpg
186|Alfred Pennyworth|2|63 10 17 10 7 55|a:17-alfred-pennyworth.jpg
187|Cyborg Superman|2|75 93 92 100 100 80|a:195-cyborg-superman.jpg
188|Bumblebee|2|63 28 25 10 47 35|a:142-bumblebee.jpg
189|Vibe|2|50 10 17 30 99 30|a:692-vibe.jpg
190|Steel|2|81 82 53 90 64 64|a:635-steel.jpg
191|Black Canary|3|63 8 33 20 52 80|a:97-black-canary.jpg
192|Batgirl|3|88 11 33 40 34 90|a:63-batgirl.jpg
193|Mister Freeze|3|75 32 12 70 37 28|a:457-mister-freeze.jpg
194|Killer Croc|3|19 53 35 90 53 60|a:386-killer-croc.jpg
195|King Shark|3|50 88 50 90 86 40|a:390-king-shark.jpg
196|Deadshot|3|50 10 23 28 55 80|a:214-deadshot.jpg
197|Hawkgirl|3|50 28 53 99 96 72|a:315-hawkgirl.jpg
198|Blue Beetle|3|50 34 58 80 100 30|a:126-blue-beetle-iii.jpg
199|Static|3|69 8 42 50 90 40|a:634-static.jpg
200|Krypto|3|9 80 100 90 82 40|a:396-krypto.jpg
201|Superboy|3|75 95 83 90 95 60|a:641-superboy.jpg
202|Power Girl|3|94 100 100 100 100 75|a:524-power-girl.jpg
203|Bizarro|3|38 95 100 100 100 85|a:93-bizarro.jpg
204|Gorilla Grodd|3|81 53 33 70 100 65|a:294-gorilla-grodd.jpg
205|Captain Cold|3|50 10 17 20 28 20|a:152-captain-cold.jpg
206|Black Manta|3|75 28 50 60 76 85|a:105-black-manta.jpg
207|Solomon Grundy|3|9 93 13 100 92 30|a:609-solomon-grundy.jpg
208|Cheetah|3|88 100 88 80 78 95|a:174-cheetah-iii.jpg
209|Doctor Fate|3|81 16 25 80 100 50|a:224-doctor-fate.jpg
210|Ozymandias|3|100 18 33 20 49 95|a:508-ozymandias.jpg
211|The Comedian|3|63 14 17 10 12 80|a:657-the-comedian.jpg
212|Firestorm|3|50 53 58 56 100 42|a:260-firestorm.jpg
213|Kid Flash|3|25 4 92 42 20 30|a:384-kid-flash.jpg
214|Anti-Monitor|3|88 100 50 100 100 90|a:32-anti-monitor.jpg
215|Enchantress|3|63 14 25 60 100 40|a:242-enchantress.jpg
216|Batman Beyond|3|81 40 29 55 63 90|a:69-batman.jpg
217|Poison Ivy|4|81 14 21 40 100 40|a:522-poison-ivy.jpg
218|Green Arrow|4|81 12 35 28 39 90|a:298-green-arrow.jpg
219|Martian Manhunter|4|100 95 92 100 100 85|a:432-martian-manhunter.jpg
220|Shazam|4|88 100 88 95 100 75|a:156-captain-marvel.jpg
221|Robin|4|88 11 27 28 32 85|a:561-robin.jpg
222|Red Hood|4|75 12 23 28 35 95|a:546-red-hood.jpg
223|Two-Face|4|88 10 12 14 9 28|a:678-two-face.jpg
224|Riddler|4|100 10 12 14 10 14|a:558-riddler.jpg
225|Penguin|4|75 10 12 28 30 45|a:514-penguin.jpg
226|Scarecrow|4|81 10 12 14 48 50|a:576-scarecrow.jpg
227|Raven|4|50 10 29 70 84 40|a:542-raven.jpg
228|Starfire|4|50 80 33 85 59 70|a:632-starfire.jpg
229|Beast Boy|4|50 28 50 70 79 40|a:76-beast-boy.jpg
230|General Zod|4|94 100 96 100 100 95|a:278-general-zod.jpg
231|Brainiac|4|100 95 63 90 60 75|a:136-brainiac.jpg
232|Sinestro|4|75 85 53 64 100 55|a:601-sinestro.jpg
233|Zatanna|4|81 10 23 28 100 56|a:730-zatanna.jpg
234|Swamp Thing|4|88 95 25 100 100 55|a:645-swamp-thing.jpg
235|Rorschach|4|75 10 29 20 23 80|a:569-rorschach.jpg
236|Ra's Al Ghul|4|100 28 32 42 27 100|a:538-ras-al-ghul.jpg
237|Zoom|4|50 10 100 28 100 28|a:731-zoom.jpg
238|Professor Zoom|4|94 10 100 20 83 20|a:528-professor-zoom.jpg
239|John Constantine|4|63 10 8 40 54 65|a:367-john-constantine.jpg
240|Lobo|4|94 100 54 100 100 85|a:413-lobo.jpg
241|Harley Quinn|5|88 12 33 65 55 80|a:309-harley-quinn.jpg
242|Aquaman|5|81 85 79 80 100 80|a:38-aquaman.jpg
243|Green Lantern|5|69 90 75 80 100 70|a:306-hal-jordan.jpg
244|Darkseid|5|88 100 83 100 100 95|a:204-darkseid.jpg
245|Lex Luthor|5|100 53 25 65 68 70|a:405-lex-luthor.jpg
246|Catwoman|5|69 11 33 28 27 85|a:165-catwoman.jpg
247|Nightwing|5|88 11 33 28 36 100|a:491-nightwing.jpg
248|Deathstroke|5|75 30 35 100 47 90|a:216-deathstroke.jpg
249|Supergirl|5|94 100 100 100 100 75|a:643-supergirl.jpg
250|Cyborg|5|75 53 42 85 71 64|a:194-cyborg.jpg
251|Bane|5|88 38 23 56 51 95|a:60-bane.jpg
252|Doomsday|5|75 100 67 100 100 90|a:230-doomsday.jpg
253|Dr Manhattan|5|88 100 42 100 100 42|a:233-dr-manhattan.jpg
254|Black Adam|5|88 100 92 100 100 56|a:95-black-adam.jpg
255|Batman|6|100 26 27 50 47 100|a:70-batman.jpg
256|Superman|6|94 100 100 100 100 85|a:644-superman.jpg
257|Joker|6|100 10 12 60 43 70|a:370-joker.jpg
258|Wonder Woman|6|88 100 79 100 100 100|a:720-wonder-woman.jpg
259|Flash|6|88 48 100 60 100 60|a:265-flash-ii.jpg`
}

export const HEROES = Object.entries(ROSTER).flatMap(([verse, lines]) => lines.trim().split('\n').map(line => {
  const [n, name, stars, stats, picture] = line.split('|')
  return { n: Number(n), name, verse, stars: Number(stars), stats: stats.split(' ').map(Number), picture: PICTURES[picture[0]] + picture.slice(2) }
}))
