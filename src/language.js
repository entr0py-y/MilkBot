// Common words that English doesn't have. "bhai" and "yaar" are left out: the bot may say those in English too.
const HINDI = new Set(`hai hain nahi nahin nhi kya kyu kyun kyunki tu tum tera teri tere mera meri humko tumhe tumhare tumhara tujhe tujhko mujhe mujhko tereko mereko
ka ki ke ko se aur bhi toh raha rahi rahe rha rhi kar karta karti karte karo karle karna karke kiya wala wali wale abhi phir matlab sab apna apni apne mein hu hoon tha thi gaya gayi gaye
bata batao kaise kaisa kaun kab kahan uska uski uske usko iska iski iske isko chahiye hoga hogi jao aaja khud khudki khudka bas wahi yahi kuch koi kitna kitni bol bolo dekh dekho suno
hua hui lagta lagata paise dost pehle baad ek saath jaisa waise accha acha theek thik zyada kam dimaag baithe raho sirf pata kal aaj tak liye dega degi lena dena mila milega sahi
naya nayi naye karega karegi karenge karne seekh samajh samjha bolta bolti jata jati aata aati jayega jayegi aayega phele tumhari hamara yeh woh usse isse kisi`.split(/\s+/))
const NAMED = /\b(hindi|hinglish|urdu|punjabi|bengali|bangla|marathi|gujarati|tamil|telugu|haryanvi|bhojpuri|translate|translation)\b/i

/** Whether a line is mostly Hindi, in either script. An English line that quotes a Hindi word or two is not. */
export function isHinglish(text = '') {
  if (/\p{Script=Devanagari}{2}/u.test(text)) return true
  const words = text.toLowerCase().match(/[a-z']+/g) ?? []
  const hindi = words.filter(word => HINDI.has(word)).length
  return hindi >= 2 && hindi / words.length >= 0.35
}

/** Whether someone brings up a language themselves. Then the bot is free to use it. */
export const namesLanguage = text => NAMED.test(text)

/** Put right next to the message, because the one instruction far above loses against a chat full of Hinglish. */
export const REMINDER = {
  english: '[Write your reply in English, no matter what language this or the earlier messages are in.]',
  hinglish: '[Write your reply in Hinglish.]'
}
