/**
 * What /closest asks, as "question | answer | unit". Only things that stay the same: a record that gets broken would make a right guess wrong.
 */
const LIST = `how many bones does an adult human have | 206 | bones
how many teeth does an adult human have, wisdom teeth included | 32 | teeth
how many baby teeth do kids have before they fall out | 20 | teeth
how many bones are in one human hand, wrist included | 27 | bones
how many bones are in one human foot, ankle included | 26 | bones
how many chromosomes are in a normal human body cell | 46 | chromosomes
how many bones are in the human skull, not counting the tiny ear bones | 22 | bones
how many bones are in a giraffe's neck | 7 | bones
how many bones does a shark have | 0 | bones
how many hearts does an octopus have | 3 | hearts
how many legs does a lobster have, claws included | 10 | legs
how many teeth does an adult dog have | 42 | teeth
how many teeth does an adult cat have | 30 | teeth
how many chromosomes does a dog have | 78 | chromosomes
how many toes does a normal cat have in total | 18 | toes
how many months is an african elephant pregnant, about | 22 | months
how many days does a chicken egg take to hatch, about | 21 | days
how many wings does a bee have | 4 | wings
how many metres tall is mount everest | 8849 | metres
how many metres tall is k2 | 8611 | metres
how many metres tall is mount kilimanjaro | 5895 | metres
how many metres tall is the burj khalifa | 828 | metres
how many floors does the burj khalifa have above ground | 163 | floors
how many metres tall is the eiffel tower, antennas included | 330 | metres
how many metres tall is the statue of liberty, from the ground to the torch | 93 | metres
how many metres tall is the shanghai tower | 632 | metres
how many metres tall is taipei 101 | 508 | metres
how many floors does the empire state building have | 102 | floors
how many metres tall is big ben's tower | 96 | metres
how many metres tall is angel falls in venezuela, all its drops counted | 979 | metres
how many metres deep is lake baikal at its deepest point | 1642 | metres
how many km long is the suez canal | 193 | km
how many km long is the panama canal, from deep water to deep water | 82 | km
how many km long is the channel tunnel between england and france | 50.5 | km
how many metres long is the whole golden gate bridge, ramps on both sides included | 2737 | metres
how many km long is the great wall of china, all parts counted | 21196 | km
how many km long is the trans-siberian railway | 9289 | km
how many km is it around the earth at the equator | 40075 | km
how many km away is the moon on average | 384400 | km
how many km wide is the moon | 3475 | km
how many countries are in the united nations | 193 | countries
how many countries in africa are in the united nations | 54 | countries
how many countries are in south america | 12 | countries
how many time zones does russia have | 11 | time zones
how many time zones does france have, with its islands but without antarctica | 12 | time zones
how many time zones does china have | 1 | time zone
how many countries share a land border with china | 14 | countries
how many countries share a land border with germany | 9 | countries
how many official languages does south africa have | 12 | languages
how many cantons does switzerland have | 26 | cantons
how many stars are on the eu flag | 12 | stars
how many stars are on the australian flag | 6 | stars
how many stripes are on the us flag | 13 | stripes
how many moons does mars have | 2 | moons
how many earth days does a year on mars take | 687 | days
how many earth days does a year on mercury take | 88 | days
how many earth years does neptune need to go around the sun | 165 | years
how many earth days does venus need to spin around once | 243 | days
how many minutes does sunlight need to reach earth | 8.3 | minutes
how many people have walked on the moon | 12 | people
how many earths would fit next to each other across the sun | 109 | earths
how many km does light travel in one second | 299792 | km
how many metres does sound travel in one second, in air at 20 °C | 343 | metres
how many degrees celsius is the surface of the sun, about | 5500 | °C
how many billion years old is the universe | 13.8 | billion years
how many billion years old is the earth | 4.54 | billion years
how many elements are in the periodic table | 118 | elements
what's the atomic number of gold | 79 | 
at how many degrees celsius does gold melt | 1064 | °C
how many degrees below zero celsius is the coldest temperature possible | 273.15 | °C
how many prime numbers are there below 100 | 25 | primes
what do you get when you add up every number from 1 to 100 | 5050 | 
what's 2 multiplied by itself until there are ten 2s (2^10) | 1024 | 
how many seconds are in a day | 86400 | seconds
how many minutes are in a normal year | 525600 | minutes
how many hours are in a week | 168 | hours
how many days is a million seconds | 11.6 | days
how many years is a billion seconds | 31.7 | years
how many squares are on a chessboard, counting every size | 204 | squares
how many times a day do the two hands of a clock overlap | 22 | times
how many letters does the greek alphabet have | 24 | letters
how many letters does the russian alphabet have | 33 | letters
how many dots are on a dice in total | 21 | dots
how many tiles are in a normal domino set (double six) | 28 | tiles
how many tiles are in an english scrabble set | 100 | tiles
how many spaces are on a monopoly board | 40 | spaces
how many chess pieces are on the board at the start | 32 | pieces
how many keys does a normal piano have | 88 | keys
how many black keys does a normal piano have | 36 | keys
how many strings does a concert harp have | 47 | strings
what's the most points you can score with 3 darts | 180 | points
what's a perfect score in bowling | 300 | points
what's the highest possible snooker break without a free ball | 147 | points
how many balls are on a snooker table at the start, white included | 22 | balls
how many km long is a marathon | 42.195 | km
how many metres wide is a football goal | 7.32 | metres
how many metres high is a basketball hoop | 3.05 | metres
how many holes are in a full round of golf | 18 | holes
how many metres long is a tennis court | 23.77 | metres
how many feathers are in a proper badminton shuttlecock | 16 | feathers
how many seconds did usain bolt's 100 metre world record take | 9.58 | seconds
how many seconds did usain bolt's 200 metre world record take | 19.19 | seconds
how many ballon d'or awards has lionel messi won | 8 | awards
how many ballon d'or awards has cristiano ronaldo won | 5 | awards
how many olympic gold medals did michael phelps win | 23 | golds
how many olympic medals did michael phelps win in total | 28 | medals
how many goals were scored at the 2022 football world cup, shootouts not counted | 172 | goals
how many olympic gold medals did usain bolt finish with | 8 | golds
how many players does a water polo team have in the water | 7 | players
how many points is a touchdown worth in american football, before the extra kick | 6 | points
how many squares are on a chessboard, counting only the small ones | 64 | squares
how many players are on an ice hockey team on the ice, goalie included | 6 | players
how many grand slam singles titles did roger federer win | 20 | titles
how many grand slam singles titles did rafael nadal win | 22 | titles
how many f1 world titles did michael schumacher win | 7 | titles
how many points did wilt chamberlain score in his record nba game | 100 | points
how many points did kobe bryant score in his best game | 81 | points
what year was the first modern olympics | 1896 | 
what year was the first football world cup | 1930 | 
what year was the first super bowl played | 1967 | 
what year did youtube start | 2005 | 
what year did facebook start | 2004 | 
what year did instagram come out | 2010 | 
what year did whatsapp start | 2009 | 
what year did twitter start | 2006 | 
what year did snapchat come out | 2011 | 
what year did discord come out | 2015 | 
what year was google founded | 1998 | 
what year did gmail come out | 2004 | 
what year did wikipedia start | 2001 | 
what year was amazon founded | 1994 | 
what year was netflix founded | 1997 | 
what year was apple founded | 1976 | 
what year was microsoft founded | 1975 | 
what year did samsung start, as a small trading shop | 1938 | 
what year was nintendo founded | 1889 | 
what year was lego founded | 1932 | 
what year was ikea founded | 1943 | 
what year was coca-cola invented | 1886 | 
what year did the mcdonald brothers open the first mcdonald's | 1940 | 
what year did the first iphone come out | 2007 | 
what year did the first playstation come out in japan | 1994 | 
what year did pac-man come out | 1980 | 
what year did the game super mario bros come out | 1985 | 
what year did the first pokemon games come out in japan | 1996 | 
what year did the full version of minecraft come out | 2011 | 
what year did gta vice city come out | 2002 | 
what year did gta san andreas come out | 2004 | 
what year did gta v come out | 2013 | 
what year was the first call from a handheld mobile phone | 1973 | 
what year was the first sms sent | 1992 | 
what year did the titanic sink | 1912 | 
what year did the berlin wall fall | 1989 | 
what year did world war 1 start | 1914 | 
what year did the wright brothers first fly a plane | 1903 | 
what year was the telephone patented | 1876 | 
what year did the french revolution start | 1789 | 
what year did columbus reach america | 1492 | 
what year was the chernobyl disaster | 1986 | 
what year did people first land on the moon | 1969 | 
what year did sputnik, the first satellite, go up | 1957 | 
what year was the hubble telescope launched | 1990 | 
what year is halley's comet coming back | 2061 | 
what year did the eiffel tower open | 1889 | 
what year did mickey mouse first show up in cinemas | 1928 | 
what year did superman first appear in a comic | 1938 | 
what year did batman first appear in a comic | 1939 | 
what year did spider-man first appear in a comic | 1962 | 
what year did the first star wars film come out | 1977 | 
what year did jurassic park come out in cinemas | 1993 | 
what year did toy story come out | 1995 | 
what year did the first harry potter book come out | 1997 | 
what year did the first iron man film come out | 2008 | 
what year did the simpsons get their own show | 1989 | 
what year did friends first air | 1994 | 
what year did the dragon ball manga start | 1984 | 
what year did the one piece manga start | 1997 | 
what year did the naruto manga start | 1999 | 
how many episodes does friends have | 236 | episodes
how many episodes does breaking bad have | 62 | episodes
how many episodes does game of thrones have | 73 | episodes
how many seasons does the us version of the office have | 9 | seasons
how many episodes does how i met your mother have | 208 | episodes
how many episodes does the big bang theory have | 279 | episodes
how many episodes does brooklyn nine-nine have | 153 | episodes
how many episodes does death note have | 37 | episodes
how many episodes does the first naruto anime have, before shippuden | 220 | episodes
how many episodes does naruto shippuden have | 500 | episodes
how many episodes does dragon ball z have, in japan | 291 | episodes
how many episodes does fullmetal alchemist brotherhood have | 64 | episodes
how many oscars did the film titanic win | 11 | oscars
how many minutes long is avengers endgame, the 2019 version | 181 | minutes
how many minutes long is interstellar | 169 | minutes
how many minutes long is the dark knight | 152 | minutes
how many cm tall was the tallest man ever measured | 272 | cm
how many years old was the oldest person ever | 122 | years
how many cm tall is michael jordan | 198 | cm
how many metres long was the titanic | 269 | metres
how many wheels does an airbus a380 have | 22 | wheels
how many metres wide are the wings of an airbus a380, tip to tip | 79.8 | metres
how many years was elizabeth ii the queen | 70 | years
how old was mozart when he died | 35 | years
how old was einstein when he died | 76 | years
how many wives did henry viii have | 6 | wives
how many rooms does the main white house building have, without the wings | 132 | rooms
how many rooms does buckingham palace have | 775 | rooms
how many years did the hundred years' war last | 116 | years
how many characters fit in one tweet when twitter started | 140 | characters
how many characters fit in one sms | 160 | characters
how many sheets are in a full pack of printer paper | 500 | sheets
how many dollars did the cheapest first iphone cost when it came out | 499 | dollars
how many original pokemon are there in the first generation | 151 | pokemon`

export const NUMBERS = LIST.split('\n').map(line => {
  const [question, answer, unit = ''] = line.split('|').map(part => part.trim())
  return { question, answer: Number(answer), unit, isYear: /^what year\b/.test(question) }
})
