/** Hangman words by hint. One word each, letters only. */
export const WORDS = {
  movies: 'inception titanic interstellar avatar gladiator joker frozen shrek deadpool oppenheimer parasite jumanji matrix psycho rocky moana tangled ratatouille zootopia madagascar minions godzilla twilight batman superman aquaman barbie tenet dunkirk memento logan venom wicked encanto bambi cinderella aladdin mulan casablanca braveheart goodfellas whiplash sholay dangal lagaan pathaan jawan baahubali pushpa stree drishyam golmaal dhoom krrish andhadhun barfi swades devdas chhaava kantara',
  space: 'galaxy asteroid comet nebula astronaut satellite telescope meteor orbit eclipse rocket supernova gravity planet mercury venus jupiter saturn uranus neptune pluto spaceship spacecraft universe cosmos constellation observatory atmosphere crater quasar pulsar aurora equinox sunspot starlight stargazing alien wormhole sputnik chandrayaan mangalyaan hubble apollo astronomy stardust spacesuit spacewalk shuttle andromeda cosmonaut moonwalk meteorite zodiac martian exoplanet weightless',
  music: 'guitar drums violin piano chorus melody concert playlist microphone rhythm trumpet album vinyl flute saxophone harmonica ukulele banjo cello tabla sitar dholak harmonium clarinet xylophone tambourine accordion synthesizer orchestra symphony soundtrack karaoke singer lyrics harmony remix ballad reggae opera ghazal qawwali bhangra spotify earphones amplifier drummer guitarist composer conductor musician beatbox mixtape acoustic falsetto soprano tempo octave lullaby anthem crescendo metronome',
  food: 'pizza noodles burger pasta pancake sandwich lasagna sushi tacos waffle donut omelette brownie popcorn croissant dumpling biryani samosa paneer paratha chutney jalebi momos rajma kebab tandoori raita kulfi rasgulla ladoo cheesecake spaghetti macaroni ravioli pretzel burrito quesadilla nachos milkshake smoothie cupcake muffin chocolate strawberry pineapple watermelon mango avocado broccoli mushroom cucumber cauliflower pomegranate blueberry ketchup mayonnaise mustard cinnamon porridge custard pudding ramen',
  animals: 'elephant giraffe penguin crocodile kangaroo octopus peacock cheetah dolphin hedgehog squirrel flamingo buffalo chimpanzee gorilla orangutan leopard jaguar panther tiger zebra rhinoceros hippopotamus camel alpaca koala panda raccoon badger beaver walrus seahorse starfish jellyfish lobster scorpion tarantula butterfly dragonfly grasshopper caterpillar mosquito chameleon iguana tortoise salamander platypus ostrich pelican parrot woodpecker hummingbird vulture sparrow pigeon chihuahua labrador dalmatian mongoose porcupine armadillo reindeer meerkat',
  places: 'paris tokyo london singapore dubai iceland australia bangkok venice cairo sydney toronto madrid seoul mumbai delhi kolkata bangalore hyderabad chennai jaipur manali shimla kashmir kerala udaipur varanasi lucknow ladakh darjeeling rishikesh berlin amsterdam barcelona athens istanbul moscow vienna prague lisbon dublin zurich budapest chicago miami hollywood manhattan california texas hawaii mexico brazil argentina egypt morocco kenya maldives nepal bhutan vietnam shanghai osaka melbourne switzerland antarctica',
  games: 'minecraft valorant fortnite tetris pacman roblox chess tekken pokemon terraria hitman monopoly overwatch portal skyrim fallout cyberpunk bloodborne cuphead undertale celeste hades starcraft warcraft warzone battlefield uncharted bioshock borderlands palworld splatoon kirby zelda mario metroid solitaire sudoku scrabble carrom jenga pictionary charades minesweeper pinball brawlhalla frogger simcity witcher runescape genshin sekiro subnautica factorio balatro silksong dominoes backgammon crossword wordle hopscotch dodgeball',
  anime: 'naruto onepiece bleach haikyuu sasuke gojo luffy itachi goku tanjiro eren kakashi zoro vegeta gohan frieza piccolo sanji chopper usopp nezuko zenitsu inosuke rengoku mikasa armin sukuna megumi nobara itadori hinata sakura madara obito jiraiya orochimaru gaara shikamaru minato boruto ichigo rukia aizen killua hisoka kurapika saitama genos deku bakugo todoroki ryuk lelouch gintoki kaneki denji makima pikachu doraemon nobita shinchan totoro evangelion inuyasha beyblade frieren dandadan berserk',
  college: 'assignment attendance canteen dormitory semester professor deadline internship laboratory library syllabus freshman lecture thesis examination scholarship graduation principal classroom notebook textbook hostel backbencher topper timetable projector blackboard whiteboard presentation certificate placement engineering mathematics physics chemistry biology economics psychology history philosophy sociology practical seminar workshop orientation convocation roommate classmate tuition curriculum department faculty lecturer marksheet homework plagiarism revision stationery highlighter backlog admission campus diploma',
  things: 'umbrella headphones backpack charger toothbrush calculator pillow scooter fridge keyboard spectacles suitcase blanket mirror candle bottle bucket curtain carpet mattress ladder hammer screwdriver scissors stapler envelope lantern flashlight camera television microwave refrigerator toaster blender kettle chopsticks wallet sunglasses necklace bracelet perfume lipstick shampoo toothpaste handkerchief wristwatch helmet bicycle skateboard wheelchair ambulance helicopter parachute balloon compass binoculars magnet battery laptop doorbell padlock doormat newspaper typewriter',
  sports: 'football badminton hockey tennis baseball swimming marathon wrestling archery basketball volleyball surfing cricket kabaddi karate boxing gymnastics snowboarding skiing rugby squash fencing taekwondo weightlifting javelin discus hurdles sprinting cycling rowing sailing kayaking climbing trekking bodybuilding snooker billiards softball handball netball lacrosse triathlon decathlon olympics referee umpire goalkeeper wicketkeeper batsman stadium scoreboard championship tournament dribbling penalty trampoline parkour'
}

/** For /scramble, by topic. Only words whose letters don't make another common word. */
export const SCRAMBLES = {
  food: 'samosa paneer biryani paratha chutney pizza sugar salad curry honey onion butter cookie noodle potato tomato banana carrot cheese biscuit popcorn pancake ketchup coconut avocado sandwich broccoli cucumber chocolate mushroom pineapple spaghetti strawberry candy juice toast bacon salsa sushi pasta donut fudge jelly kebab momos syrup berry apple guava idli halwa kulfi ladoo wafer cream nacho gravy latte chili flour wheat yogurt pepper garlic jalebi pickle cereal waffle muffin turnip almond cashew walnut custard pudding lasagna mustard pumpkin brownie spinach cabbage lettuce noodles burrito cupcake milkshake cheesecake mayonnaise watermelon cauliflower blueberry pomegranate buttermilk cinnamon',
  animals: 'shark eagle pigeon peacock buffalo tiger zebra panda camel koala rabbit monkey turtle donkey giraffe penguin dolphin cheetah octopus gorilla elephant kangaroo squirrel crocodile butterfly hedgehog flamingo chameleon sheep goose puppy kitty bunny hippo rhino lemur moose skunk squid robin raven crow duck frog toad hyena gecko viper bison llama hawk moth worm ferret walrus beaver cattle jaguar turkey python lizard leopard ostrich panther sparrow vulture raccoon mosquito reindeer porcupine chimpanzee jellyfish grasshopper caterpillar dragonfly tortoise scorpion starfish hummingbird platypus',
  college: 'exam syllabus marks class essay pencil campus degree library project lecture canteen semester notebook practical professor classroom assignment attendance calculator internship bench chalk paper ruler pupil books maths bunk quiz folder eraser topper uniform diploma scholar history physics biology textbook classmate chemistry geography economics timetable graduation dictionary scholarship blackboard presentation examination stationery mathematics',
  home: 'fridge bottle blender chair clock couch towel mirror pillow bucket window carpet blanket curtain balcony umbrella cupboard bathroom furniture toothbrush microwave floor knife broom attic razor comb quilt bulb lock fork roof oven garage kettle hammer switch toilet wallet faucet geyser ceiling cushion lantern dustbin mattress staircase wardrobe bookshelf chandelier dishwasher refrigerator broomstick fireplace television',
  travel: 'hotel beach train visa ticket airport luggage journey tourist passport vacation mountain suitcase adventure backpack helicopter cabin ferry metro truck cargo taxi bike jeep camp hike wagon cruise bridge subway tunnel scooter bicycle highway station railway compass tractor harbour platform motorcycle ambulance destination immigration passenger souvenir sightseeing submarine parachute expedition',
  tech: 'phone robot email mouse laptop camera browser charger website keyboard password internet software bluetooth headphones pixel emoji video audio cable chip data gamer drone modem virus screen server router coding hacker webcam scanner speaker battery chatbot console youtube antivirus database developer electricity smartphone programmer screenshot notification technology wallpaper',
  sport: 'rugby boxing hockey tennis soccer cricket archery cycling stadium football swimming badminton wrestling basketball gymnastics skateboard golf judo sumo yoga medal coach match pitch catch chess poker umpire trophy racket wicket karate skiing diving jersey helmet carrom referee batsman kabaddi athlete captain running snooker javelin parkour olympics marathon goalkeeper volleyball taekwondo champion tournament scoreboard trekking handball',
  body: 'mouth cheek thumb brain ankle tooth kidney tongue stomach eyebrow forehead shoulder skeleton fingernail neck hand teeth tummy belly blood liver skull thigh hair muscle throat eyelid dimple pimple nostril eyelash moustache heartbeat intestine backbone',
  nature: 'jungle valley glacier river storm grass flower island volcano rainbow thunder tsunami waterfall lightning hurricane snowflake earthquake cliff swamp plant sunny misty wind pond tree hill daisy tulip creek flood bamboo cactus autumn spring summer winter breeze meadow pebble sunset tornado cyclone iceberg blossom jasmine monsoon drizzle sunflower marigold avalanche landslide wildfire rainforest hailstorm evergreen',
  space: 'comet orbit galaxy rocket planet saturn jupiter gravity eclipse asteroid astronaut satellite telescope solar lunar venus pluto alien rover cosmos quasar uranus neptune mercury shuttle universe supernova spaceship moonlight spacecraft observatory atmosphere starlight',
  clothes: 'shirt scarf jeans glove jacket sandal hoodie sweater pyjamas necklace bracelet raincoat sunglasses dress skirt socks belt kurta dhoti linen watch crown pocket button zipper tuxedo blouse collar sleeve blazer beanie turban anklet lehenga dupatta handbag slippers trousers leggings sneakers swimsuit waistcoat cardigan tracksuit handkerchief',
  jobs: 'barber waiter mechanic pilot judge chef doctor farmer lawyer plumber engineer scientist detective politician photographer electrician actor nurse clerk guard thief ninja agent queen king knight pirate wizard prince tailor dancer writer driver sailor author jockey butcher cashier manager dentist surgeon emperor soldier minister gardener librarian carpenter architect journalist accountant bodyguard shopkeeper receptionist firefighter pharmacist hairdresser translator fisherman president',
  fun: 'movie music party joke guitar puzzle cartoon concert holiday birthday festival magician playlist celebration laugh prank toys story comic drama piano drums witch genie fairy magic novel album gift clown slide selfie meme picnic trivia riddle gossip circus dragon zombie violin comedy karaoke lottery balloon vampire unicorn mermaid trumpet camping sticker fireworks surprise treasure superhero trampoline valentine anniversary friendship carnival',
  feelings: 'happy silly lazy crazy proud brave funny nasty sassy angry hungry sleepy lonely grumpy clumsy honest gentle jealous excited nervous curious awkward confused romantic dramatic embarrassed cheerful stubborn generous confident mysterious sarcastic hilarious emotional overthinking heartbroken disappointed',
  colours: 'black white brown pink beige ivory khaki purple orange yellow violet indigo maroon crimson lavender turquoise'
}

/** For /draw: things people can draw in a minute, and others can recognise. */
export const DRAWINGS = [
  'apple', 'banana', 'mango', 'watermelon', 'pineapple', 'strawberry', 'grapes', 'carrot', 'mushroom', 'onion', 'corn', 'egg', 'burger', 'pizza', 'samosa', 'jalebi',
  'donut', 'cake', 'ice cream', 'popcorn', 'noodles', 'sandwich', 'french fries', 'lollipop', 'birthday cake', 'coffee cup', 'tea pot', 'milk', 'cat', 'dog', 'fish', 'elephant',
  'giraffe', 'snake', 'spider', 'butterfly', 'rabbit', 'penguin', 'turtle', 'octopus', 'shark', 'crocodile', 'monkey', 'owl', 'duck', 'frog', 'bee', 'camel',
  'peacock', 'snail', 'crab', 'whale', 'lion', 'cow', 'pig', 'horse', 'scorpion', 'bat', 'house', 'door', 'window', 'chair', 'bed', 'table',
  'lamp', 'sofa', 'fan', 'toilet', 'bathtub', 'mirror', 'clock', 'key', 'lock', 'candle', 'umbrella', 'bucket', 'broom', 'toothbrush', 'television', 'fridge',
  'washing machine', 'stairs', 'ladder', 'pillow', 'car', 'bus', 'train', 'bicycle', 'rocket', 'airplane', 'helicopter', 'boat', 'truck', 'auto rickshaw', 'scooter', 'traffic light',
  'tractor', 'submarine', 'hot air balloon', 'parachute', 'anchor', 'sun', 'moon', 'star', 'rainbow', 'cloud', 'rain', 'lightning', 'snowman', 'tree', 'flower', 'cactus',
  'mountain', 'volcano', 'island', 'beach', 'waterfall', 'river', 'fire', 'leaf', 'sunflower', 'cave', 'desert', 'phone', 'laptop', 'camera', 'headphones', 'guitar',
  'drum', 'piano', 'microphone', 'book', 'pencil', 'scissors', 'backpack', 'glasses', 'hat', 'shoe', 'sock', 'tshirt', 'crown', 'ring', 'necklace', 'balloon',
  'kite', 'gift', 'flag', 'bell', 'magnet', 'battery', 'hammer', 'axe', 'sword', 'bomb', 'telescope', 'robot', 'ghost', 'skeleton', 'pirate', 'ninja',
  'witch', 'wizard', 'king', 'angel', 'alien', 'zombie', 'vampire', 'mermaid', 'dragon', 'unicorn', 'clown', 'eye', 'ear', 'nose', 'hand', 'foot',
  'tooth', 'heart', 'brain', 'moustache', 'beard', 'skull', 'cricket bat', 'football', 'basketball', 'trophy', 'dice', 'chess', 'swimming', 'skateboard', 'boxing', 'castle',
  'bridge', 'tent', 'temple', 'school', 'hospital', 'taj mahal', 'pyramid', 'eiffel tower', 'lighthouse', 'windmill', 'igloo', 'sleeping', 'dancing', 'crying', 'fishing', 'cooking',
  'running', 'wedding', 'sandcastle', 'treasure chest', 'spider web', 'shopping cart', 'fireworks', 'campfire', 'playground', 'bus stop', 'night sky', 'magic wand', 'jellyfish', 'dinosaur', 'kangaroo', 'hedgehog',
  'bird nest', 'pancake'
]

/** What else is right when someone guesses one of those. */
export const ALSO_DRAWN = {
  television: ['tv'], airplane: ['plane', 'aeroplane'], bicycle: ['cycle', 'bike'], phone: ['mobile', 'cellphone', 'mobile phone'], fridge: ['refrigerator'], tshirt: ['shirt'], 'auto rickshaw': ['auto', 'rickshaw'],
  lightning: ['thunder'], moustache: ['mustache'], football: ['soccer'], glasses: ['specs', 'spectacles', 'sunglasses'], sofa: ['couch'], donut: ['doughnut'], crocodile: ['alligator'], 'hot air balloon': ['air balloon'], stairs: ['staircase'],
  boat: ['ship'], necklace: ['chain'], bathtub: ['tub'], broom: ['jhadu'], gift: ['present'], 'tea pot': ['kettle'], 'coffee cup': ['coffee', 'cup', 'mug', 'tea cup'], king: ['raja'], sandcastle: ['sand castle'], sleeping: ['sleep'], dancing: ['dance'],
  crying: ['cry'], fishing: ['fisherman'], running: ['run'], cooking: ['cook', 'chef'], 'cricket bat': ['cricket'], swimming: ['swim'], 'birthday cake': ['birthday'], fireworks: ['firecrackers', 'crackers'], campfire: ['bonfire'], 'french fries': ['fries'], 'night sky': ['night'],
  'spider web': ['web'], 'shopping cart': ['cart', 'trolley'], 'treasure chest': ['treasure'], 'magic wand': ['wand'], 'bird nest': ['nest']
}

/** For /survive: what happens to everyone. None of it is something that happens to people for real and leaves them hurt. */
export const DISASTERS = [
  'you wake up in a zoo at 2 am. every cage is open, and the lion already knows your name',
  "zombies have taken over your college. you're in the canteen with a tray and half a samosa",
  "your plane is going down, the pilot jumped out, and there's one parachute with a hole in it",
  "you're stuck in a lift with a bear. it hasn't noticed you yet",
  "a shark is swimming in your school's swimming pool, and you're in the middle of it",
  "you're locked in a supermarket overnight, and the mannequins have started to move",
  "your ship sank. you're on a tiny island with one coconut, a football and a very angry crab",
  'you fell into a volcano and landed on a small rock. the lava is rising slowly',
  "robots took over the world, and they're scanning everyone for signs of being human",
  "you're in a haunted house, the door just locked itself, and someone is humming upstairs",
  'a t-rex is standing outside your classroom, looking in through the window',
  "you're on a rollercoaster and the last part of the track is missing",
  'aliens beamed you up. they want one good reason not to eat humans',
  "you've been buried in sand up to your neck, and the tide is coming in",
  'a tornado is coming straight at you, and all you have is an umbrella and a bicycle',
  "you're on a frozen lake and the ice just cracked under you",
  'you shrank to the size of an ant, in your own kitchen, and your mom is sweeping',
  'a gang of monkeys has stolen your clothes and your phone, and they want to negotiate',
  "you're in the jungle at night. something big is breathing right behind you",
  "you're on a bus with no driver, going downhill, and the brakes are gone",
  'the floor is lava. really. it started a minute ago and your sofa is burning',
  "you're in the desert with no water, one sock and a camel that hates you",
  "a giant spider has built its web across your bedroom door, and it's looking at you",
  "you're a chicken now, and it's sunday morning at the butcher's",
  "you're in space, the ship has a leak, and the only tape on board is wrapping tape",
  'you opened a pyramid and the mummy inside is awake. it wants its necklace back',
  "ten thousand bees are chasing you, and you're wearing a shirt with flowers on it",
  "you're in a horror movie, the lights just went out, and you're the funny friend",
  "a flood has reached the second floor, and you're on the third with a bathtub and a broom",
  "you're tied to a railway track, and you can already hear the train",
  "an elephant is running at you, and you're standing in front of its baby",
  "you're in a castle dungeon, the guard is asleep, and the keys are on his very light sleeping dog",
  'your cable car has stopped above a canyon, and the rope is making noises',
  'you time travelled to the middle ages. they saw your phone and are calling you a witch',
  'a dragon has landed on your building and wants something shiny, right now',
  "you're in the ring with a world champion boxer, and he thinks you insulted his mother",
  "every pigeon in the city has decided that you're the enemy",
  "you're on a mountain in a snowstorm with a packet of chips and a torch with no batteries",
  "you're in a submarine, and someone has opened a window",
  "a vampire has invited you to dinner. there's only one plate on the table",
  "you've been swallowed by a whale. it's dark, it smells, and there's another person in here",
  "there's a crocodile in your bathtub, and your phone is on the other side of it",
  "you're on stage at a wedding, 500 people are waiting, and they think you're the groom's ex",
  'your clone has shown up, everyone likes it more, and it says there can only be one',
  "pirates have caught you. you're on the plank, and the sharks look hungry",
  "you're in a maze, and something with horns is in here too",
  "the moon is falling. you have an hour, a scooter and your uncle's phone number",
  'a ghost has moved into your room, and it wants you to pay the rent',
  "you're in a pit full of snakes with a flute you can't play",
  "the king has made you his food taster. today's soup is green, and it's bubbling",
  "you're on a quiz show, and every wrong answer lowers you into the piranha tank",
  "you're in a video game with one life left, no pause button, and the boss music just started",
  "your parachute opened, and it's full of angry cats",
  "you're in a museum at night, and the dinosaur skeleton just turned its head",
  "an avalanche is behind you, and you're on skis for the first time in your life",
  'your wi-fi is gone, your phone is at 1%, and an army of ninjas wants the password',
  "you're hiding in a cupboard, the killer is in the room, and your stomach is about to growl",
  "you woke up as the captain of a football team that's 7 to 0 down, and the fans have come onto the pitch",
  "gravity just stopped working, and you're outside",
  "you're inside a washing machine, and someone just pressed start",
  'a genie has given you one wish, but his bigger, angrier brother wants the lamp back',
  'all the toys from your childhood are back, and they remember how you treated them',
  "you're on a sinking raft with a goat, a cabbage and a wolf, and none of them can swim",
  'the last pizza on earth is in your hands, and the whole city knows where you live',
  'a kraken has picked up your boat and is shaking it like a snow globe',
  "you're stuck at the top of a giant wheel in a thunderstorm, holding a metal rod",
  "you ate a chilli so hot that you're breathing real fire, and you're in a petrol station",
  "you're a contestant in a cooking show, and the judge is a real ogre who's hungry",
  "a swarm of drones thinks you're a parcel, and they're taking you to the wrong address",
  "you've been locked in the school with the strictest teacher, and she's turned into a werewolf"
]

/** For /taboo: words people say all the time, each with the other ways to write it. */
export const TABOOS = [
  'food', 'sleep slept sleeping', 'tomorrow tmrw tmr', 'today', 'money', 'phone', 'school', 'college clg', 'exam exams', 'study studying', 'home', 'party', 'movie movies', 'song songs', 'music', 'game games', 'play playing',
  'love', 'hate', 'sorry', 'please pls plz', 'thanks thank thx', 'wait', 'really', 'actually', 'literally', 'bored boring', 'tired', 'hungry', 'crazy', 'cute', 'funny', 'joke jokes', 'weird', 'stupid', 'smart',
  'friend friends', 'guys', 'dude', 'bruh', 'brother', 'mom mummy', 'dad papa', 'girl girls', 'group', 'photo pic pics', 'video videos', 'call', 'online', 'reply', 'message msg', 'night', 'morning', 'late', 'soon', 'never', 'always', 'maybe',
  'water', 'coffee', 'chai tea', 'pizza', 'cricket', 'football', 'work', 'time', 'good', 'happy', 'nice', 'same', 'true', 'fake', 'news', 'weather', 'plan plans', 'trip', 'birthday bday', 'coins', 'yesterday', 'weekend', 'sunday', 'monday', 'busy',
  'yaar yar', 'bhai bhaiya', 'kal', 'aaj', 'nahi nhi nai', 'accha acha achha', 'sahi', 'matlab mtlb', 'pagal', 'khana', 'paisa paise', 'ghar', 'scene', 'pata', 'chalo'
]

/** Would you rather, as [this, that]. */
export const DILEMMAS = [
  ['third wheel a couple that keeps fighting', 'third wheel a couple that baby talks'],
  ['get ignored after a joke in the group', 'get one pity haha after a joke in the group'],
  ['attend every 8 am class for a whole semester', 'beg the professor for attendance at the end'],
  ['cancel the plan an hour before and feel guilty', 'go to the plan and count minutes till home'],
  ['travel with a friend who plans every minute', 'travel with a friend who plans nothing at all'],
  ['apologise first when it was their fault', 'stay in a cold war for three weeks'],
  ['get a 6 minute voice note from a friend', 'get 43 one-word messages from a friend'],
  ['get long replies, but 9 hours late', 'get replies in 9 seconds, but only ok'],
  ['always be the friend who has to plan the trip', 'always be the friend who gets told the plan last'],
  ['share a room with someone who snores', 'share a room with someone who snoozes 9 alarms'],
  ['know which friend talks behind your back', 'know what they said but not who said it'],
  ['tell a friend you can\'t afford the plan', 'make up a family function and stay home'],
  ['only text in voice notes for a month', 'only text in full formal english for a month'],
  ['split the bill equally after eating only fries', 'ask for a separate bill in front of everyone'],
  ['study for a month and score 62', 'study for one night and score 48'],
  ['have your mom call your roommate daily', 'have your mom join your college group chat'],
  ['confess to your crush and get a thumbs up', 'never confess and watch them date your friend'],
  ['tell a friend their new partner is annoying', 'act like you love their partner for three years'],
  ['get put in a group with your ex', 'get put in a group with four people who never reply'],
  ['live with a roommate who uses all your stuff', 'live with a roommate who labels every single egg'],
  ['split every bill to the exact coin', 'always pay extra and quietly remember it'],
  ['take the stairs to the 6th floor every day', 'make small talk in the lift every day'],
  ['find out your friends have a group without you', 'find out they all muted you in the main group'],
  ['pay for everyone and chase them for it', 'let someone else pay and get chased for it'],
  ['reach the airport 4 hours early every time', 'reach the gate at final call every time'],
  ['let a friend take credit for your best joke', 'let a friend explain your best joke to everyone'],
  ['make one person\'s wifi buffer whenever you like', 'make one person\'s alarm ring whenever you like'],
  ['remind a friend five times about one dollar', 'forget the dollar and stay bitter for a year'],
  ['tell your best friend their singing is terrible', 'sit through their singing at every single party'],
  ['always get the last word but never an apology', 'always get an apology but never the last word'],
  ['win every board game and be called a cheater', 'lose every board game and be called a good sport'],
  ['owe a friend money for six months', 'have a friend owe you money for six months'],
  ['go on a trip with only your friend\'s friends', 'skip the trip and watch all the stories'],
  ['be the last to know a friend\'s big secret', 'be the only one who knows it and can\'t tell anyone'],
  ['never use snooze again', 'never nap in the afternoon again'],
  ['apologise in person with full eye contact', 'apologise in the group chat with everyone reading'],
  ['top the class and have everyone say you got lucky', 'score average and have everyone call you a genius'],
  ['practise a comeback and never get to use it', 'use the comeback and fumble the last word'],
  ['unmute by mistake while gossiping in online class', 'share your screen by mistake with chats open'],
  ['admit you saw the message and ignored it', 'get caught online after saying you were asleep'],
  ['wake up to 600 unread group messages', 'wake up to zero messages from anyone'],
  ['wait 45 minutes for a friend who said 5 mins', 'be the late one and get roasted all evening'],
  ['share your noodles with the whole dorm floor', 'get caught eating it alone with the door locked'],
  ['tell your parents your real marks yourself', 'wait and pray they never ask about your marks'],
  ['submit your own bad assignment on time', 'submit a great copied one and risk getting caught'],
  ['give up tea and coffee forever', 'give up all fried snacks forever'],
  ['send back the wrong order and feel awkward', 'eat the wrong order and complain for a week'],
  ['sleep with the fan off all summer', 'bathe with cold water all winter'],
  ['finish the last slice without asking', 'stare at the last slice and say nothing'],
  ['be the friend who is always right and annoying', 'be the friend who is always wrong and adorable'],
  ['have your ex do slightly better than you', 'have your class rival do slightly better than you'],
  ['go home for a week and get lectured daily', 'stay in an empty dorm for a week on canteen food'],
  ['sit in the front row next to your best friend', 'sit in the last row next to someone you avoid'],
  ['eat only canteen food for a year', 'cook every single meal yourself for a year'],
  ['show friends your full food delivery history', 'show friends your full screen time report'],
  ['wear the same outfit to every wedding', 'wear whatever your mom picks to every wedding'],
  ['always get a cab driver who talks nonstop', 'always get a cab driver who calls 6 times'],
  ['bargain loudly while your crush watches', 'get badly overcharged while your crush watches'],
  ['get your card declined in front of your crush', 'get a scolding call from mom in front of your crush'],
  ['send a crush rant to the family group', 'send a family rant to your crush'],
  ['post a story and get zero replies', 'post a story and get a reply from your professor'],
  ['unsend a message and get asked what it was', 'leave a message up and regret it all night'],
  ['answer every call on the first ring', 'answer every text within one minute'],
  ['see your ex watching all your stories', 'see your ex has blocked you everywhere'],
  ['do the whole group project alone', 'do nothing and get exposed during the presentation'],
  ['have your best friend date your ex', 'have your best friend date your current crush'],
  ['have friends tease you loudly near your crush', 'have friends talk to your crush on your behalf'],
  ['have your friends forget your birthday', 'have them plan a surprise with people you dislike'],
  ['give one bite of your food to anyone who asks', 'never get a bite of anyone else\'s food'],
  ['get free food delivery for life', 'get free cab rides within your city for life'],
  ['skip a shower to sleep 20 more minutes', 'skip breakfast to sleep 20 more minutes'],
  ['forget the name of someone you\'ve known for a year', 'be called the wrong name for a year and allow it'],
  ['give a friend your notes and see them beat you', 'refuse a friend your notes and have everyone know'],
  ['let your mom reply to your dms for a day', 'let your best friend reply to your dms for a day'],
  ['get proved wrong by the friend who never lets go', 'get proved wrong by the junior you were teaching'],
  ['pass your unlocked phone around the group', 'read your last 20 chats aloud to the group'],
  ['have last seen on for everyone forever', 'have blue ticks on for everyone forever'],
  ['lend your charger when you\'re at 15%', 'lend your hotspot when you have 200 mb left'],
  ['trip on stage while collecting an award', 'clap alone in a silent auditorium'],
  ['fail a subject your best friend also failed', 'just pass a subject your best friend topped']
]

/** For /imposter: two words that are close enough for the same clues to fit both. */
export const WORD_PAIRS = `
pizza / burger
samosa / kachori
biryani / pulao
momos / dumplings
maggi / pasta
chai / coffee
lassi / milkshake
pani puri / bhel puri
gulab jamun / rasgulla
paneer / tofu
dosa / uttapam
ice cream / kulfi
ketchup / mayonnaise
popcorn / chips
chocolate / toffee
mango / papaya
lemon / orange
watermelon / muskmelon
potato / onion
honey / jam
cricket / baseball
football / rugby
badminton / tennis
chess / carrom
messi / ronaldo
kohli / dhoni
swimming / surfing
gym / yoga
cycle / scooter
bus / train
metro / tram
aeroplane / helicopter
taxi / auto rickshaw
ship / submarine
car / jeep
instagram / snapchat
whatsapp / telegram
youtube / netflix
spotify / radio
google / wikipedia
laptop / tablet
earphones / speaker
keyboard / piano
camera / mirror
charger / power bank
calculator / computer
batman / superman
spiderman / deadpool
iron man / robot
naruto / goku
pikachu / eevee
doraemon / shinchan
tom and jerry / oggy
harry potter / percy jackson
joker / clown
vampire / zombie
ghost / witch
minecraft / roblox
free fire / pubg
gta / subway surfers
ludo / snakes and ladders
diwali / christmas
holi / new year
birthday / wedding
school / college
exam / interview
homework / project
teacher / principal
library / book shop
classroom / office
hospital / clinic
hotel / hostel
mall / supermarket
cinema / theatre
beach / desert
mountain / volcano
river / lake
island / jungle
moon / sun
rain / snow
winter / autumn
cat / tiger
dog / wolf
horse / donkey
crocodile / lizard
eagle / owl
penguin / duck
shark / dolphin
mosquito / fly
butterfly / bee
elephant / rhino
pillow / blanket
umbrella / raincoat
shoes / slippers
watch / bracelet
jeans / shorts
hoodie / jacket
glasses / helmet
perfume / deodorant
toothbrush / comb
soap / shampoo
candle / torch
fan / air conditioner
fridge / cupboard
spoon / fork
knife / scissors
pen / pencil
notebook / diary
wallet / school bag
passport / aadhaar card
lift / escalator
door / window
balcony / terrace
doctor / dentist
police / army
chef / waiter
barber / tailor
pilot / astronaut
king / prime minister
boyfriend / best friend
crush / ex
neighbour / roommate
grandma / aunty
first date / job interview
breakup / divorce
gossip / secret
dream / nightmare
guitar / violin
drums / tabla
painting / photo
novel / comic
passport photo / selfie
lottery / casino
gold / diamond
bank / atm
traffic jam / long queue
`.trim().split('\n').map(line => line.split(' / '))
