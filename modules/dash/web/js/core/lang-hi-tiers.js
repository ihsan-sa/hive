// hi: the two ways to pause and a tier's usage levels (ui/worktiers.js), the words Spanish has in lang-es-tiers.js; product-test, 2026-12-17.
// Exact English keys, as in lang-es.js; __patterns for a level's choice with its share of the week. Merged in lang.js.
export default {
  "Take it back and choose again": "जवाब वापस लें और फिर से चुनें",
  "finishing up": "काम समेट रहा है",
  "Pause gently": "धीरे से रोकें",
  "Stop now": "अभी रोकें",
  "pause gently": "धीरे से रोकें",
  "stop now": "अभी रोकें",
  "pausing gently": "धीरे से रुक रहा है",
  "How": "कैसे",
  "Nothing new starts. A message you write still starts one. Resume picks work up where it stopped.": "कुछ नया शुरू नहीं होता। आपका लिखा संदेश अब भी एक शुरू करता है। फिर शुरू करें काम को वहीं से उठाता है जहाँ वह रुका था।",
  "An agent at work ends its turn at its next step, after one line on where it stood.": "काम कर रहा एजेंट अपने अगले कदम पर अपनी बारी खत्म करता है, यह एक पंक्ति लिखकर कि वह कहाँ था।",
  "All work is pausing gently until you resume it.": "जब तक आप फिर शुरू न करें, सारा काम धीरे से रुक रहा है।",
  "All work is stopped until you resume it.": "जब तक आप फिर शुरू न करें, सारा काम रुका हुआ है।",
  "To pause one focus or conversation instead, use its own menu. Settings, Work tiers can also pause or stop a tier by itself at a share of the week's usage.": "केवल एक फ़ोकस या बातचीत रोकने के लिए उसका अपना मेनू इस्तेमाल करें। सेटिंग, कार्य स्तर भी हफ़्ते के उपयोग के किसी हिस्से पर किसी स्तर को अपने आप रोक सकता है।",
  "No usage level to pause gently": "धीरे से रोकने का कोई उपयोग स्तर नहीं",
  "No usage level to stop now": "अभी रोकने का कोई उपयोग स्तर नहीं",
  "Past this share of the week's usage, the tier pauses gently: agents finish to a good stopping point": "हफ़्ते के उपयोग का यह हिस्सा पार होने पर स्तर धीरे से रुकता है: एजेंट किसी अच्छे रुकने के बिंदु तक काम पूरा करते हैं",
  "Past this share of the week's usage, the tier stops now: agents end their turn at their next step": "हफ़्ते के उपयोग का यह हिस्सा पार होने पर स्तर अभी रुकता है: एजेंट अपने अगले कदम पर बारी खत्म करते हैं",
  // an automatic usage pause (core/tiers.py usage_levels) and its Resume: design pass 1218 #1
  "Paused by usage": "उपयोग के कारण रुका हुआ",
  "Resume anyway": "फिर भी शुरू करें",
  "It runs past its usage level until usage next drops back under it": "उपयोग के फिर से नीचे आने तक यह अपनी उपयोग सीमा के पार चलता रहेगा",
  "usage passed this tier's level, so nothing new starts; it runs again by itself once usage is back under": "उपयोग इस स्तर की सीमा से ऊपर गया, इसलिए कुछ नया शुरू नहीं होगा; उपयोग नीचे आते ही यह अपने आप फिर चलेगा",
  // design pass 1218 #2, #3: the labels over a tier's stop point and levels, and the Stop now ask
  "Start nothing new past": "इसके बाद कुछ नया शुरू न करें",
  "Pause gently past": "इसके बाद धीरे से रोकें",
  "Stop now past": "इसके बाद अभी रोकें",
  __patterns: [
    [/^Pause gently at (\d+)% of the week$/, "हफ़्ते के $1% पर धीरे से रोकें"],
    [/^Stop now at (\d+)% of the week$/, "हफ़्ते के $1% पर अभी रोकें"],
  ],
};
