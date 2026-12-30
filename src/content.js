/** Hangman words by hint. One word each, letters only. */
export const WORDS = {
  movies: 'inception titanic interstellar avatar gladiator joker frozen shrek deadpool oppenheimer parasite jumanji',
  space: 'galaxy asteroid comet nebula astronaut satellite telescope meteor orbit eclipse rocket supernova gravity',
  music: 'guitar drums violin piano chorus melody concert playlist microphone rhythm trumpet album vinyl',
  food: 'pizza noodles burger pasta pancake sandwich lasagna sushi tacos waffle donut omelette brownie popcorn croissant dumpling',
  animals: 'elephant giraffe penguin crocodile kangaroo octopus peacock cheetah dolphin hedgehog squirrel flamingo buffalo',
  places: 'paris tokyo london singapore dubai iceland australia bangkok venice cairo sydney toronto madrid seoul',
  games: 'minecraft valorant fortnite tetris pacman roblox chess tekken pokemon terraria hitman monopoly',
  anime: 'naruto onepiece bleach haikyuu sasuke gojo luffy itachi goku tanjiro eren kakashi zoro',
  college: 'assignment attendance canteen dormitory semester professor deadline internship laboratory library syllabus freshman lecture thesis',
  things: 'umbrella headphones backpack charger toothbrush calculator pillow scooter fridge keyboard spectacles suitcase blanket',
  sports: 'football badminton hockey tennis baseball swimming marathon wrestling archery basketball volleyball surfing'
}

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
