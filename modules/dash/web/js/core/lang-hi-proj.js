// hi: Settings › Projects, export a project and bring one in (settings.js projectsBlock, projJob); product-test rung, 2026-11-27.
// Exact English keys; the patterns are the status lines with a project or file name in them.
const W = {
  // E207: the line in a conversation's reply place while it shows the copy kept on this device (views/comms.js readOnly)
  "Offline. This is the copy kept on this device, read only; replies need a connection.": "ऑफ़लाइन। यह इस डिवाइस पर रखी गई कॉपी है, सिर्फ़ पढ़ने के लिए; जवाब देने के लिए कनेक्शन चाहिए।",
  "Showing the chats this device last read. Trying again every few seconds.": "इस डिवाइस पर आख़िरी बार पढ़ी गई चैट दिखाई जा रही हैं। हर कुछ सेकंड में फिर कोशिश हो रही है।",
  "On, with the first line of each reply. It shows on your phone's lock screen and passes through ntfy.sh, a public service. Anyone who learns the topic below can read those lines, so keep it to yourself.": "चालू, हर जवाब की पहली पंक्ति के साथ। यह आपके फ़ोन की लॉक स्क्रीन पर दिखती है और ntfy.sh से होकर जाती है, जो एक सार्वजनिक सेवा है। नीचे दिया विषय जिसे भी पता हो, वह ये पंक्तियाँ पढ़ सकता है, इसलिए इसे अपने तक रखें।",
  "Show the reply's first line in the alert": "अलर्ट में जवाब की पहली पंक्ति दिखाएँ",
  "Hide the reply's first line": "जवाब की पहली पंक्ति छिपाएँ",
  "The alerts now carry the reply's first line.": "अब अलर्ट में जवाब की पहली पंक्ति आती है।",
  "The alerts no longer carry any words from a reply.": "अब अलर्ट में जवाब का कोई शब्द नहीं आता।",
  "Off: the alert only says something is waiting, so nothing from a reply shows on the lock screen.": "बंद: अलर्ट बस इतना कहता है कि कुछ इंतज़ार कर रहा है, इसलिए लॉक स्क्रीन पर जवाब का कुछ नहीं दिखता।",
  "Anyone who can see your phone's lock screen can read that line.": "जो भी आपके फ़ोन की लॉक स्क्रीन देख सकता है, वह यह पंक्ति पढ़ सकता है।",
  "it stopped without saying why": "यह बिना कारण बताए रुक गया",
  "your Hive restarted while this ran; start it again": "इसके चलते समय आपका Hive फिर से शुरू हुआ; इसे फिर से शुरू करें",
  "this sign-in can't follow it any more (full access ended after a while idle); it goes on running on your Hive, so sign in again and look in Projects": "यह साइन-इन अब इसे नहीं देख सकता (कुछ देर कोई गतिविधि न होने पर पूरी पहुँच खत्म हो गई); यह आपके Hive पर चलता रहता है, इसलिए फिर से साइन इन करें और प्रोजेक्ट में देखें",
  "your Hive stopped answering; it may still be running, so look in Projects in a while": "आपके Hive ने जवाब देना बंद कर दिया; यह शायद अब भी चल रहा है, इसलिए थोड़ी देर बाद प्रोजेक्ट में देखें",
  "Move a project and its history to another Hive, as a zip.": "किसी प्रोजेक्ट को उसके इतिहास के साथ, zip के रूप में, दूसरे Hive में ले जाएँ।",
  "Project to export": "एक्सपोर्ट करने का प्रोजेक्ट",
  "No projects yet": "अभी कोई प्रोजेक्ट नहीं",
  "Couldn't read the projects": "प्रोजेक्ट पढ़े नहीं जा सके",
  "Export": "एक्सपोर्ट",
  "Export the project as a zip": "प्रोजेक्ट को zip के रूप में एक्सपोर्ट करें",
  "Name on this Hive (optional)": "इस Hive पर नाम (वैकल्पिक)",
  "Name for the project brought in": "लाए गए प्रोजेक्ट का नाम",
  "Bring in a project…": "प्रोजेक्ट लाएँ…",
  "Bring in a project from a zip": "zip से प्रोजेक्ट लाएँ",
  "What it did": "इसने क्या किया",
  "Bring in a project": "प्रोजेक्ट लाएँ",
  "Exporting": "एक्सपोर्ट हो रहा है",
  "Bringing in": "लाया जा रहा है",
  // the store's own failure when the Hive gives no answer (store.js ask), in "X wasn't exported: …" (drive_app_lang notices, 11-27)
  "can't reach the server": "सर्वर तक नहीं पहुँचा जा सका",
  // the job's own refusals and lines (core/projmove.py through dash.py proj_run; design pass 12-04)
  "it isn't a zip file": "यह zip फ़ाइल नहीं है",
  "not a project export": "यह प्रोजेक्ट का एक्सपोर्ट नहीं है",
  "no HIVE-EXPORT.json in it, so it isn't a project export from a Hive": "इसमें HIVE-EXPORT.json नहीं है, इसलिए यह किसी Hive का प्रोजेक्ट एक्सपोर्ट नहीं है",
  "it used git LFS; run git lfs install in it to get the large files back": "इसमें git LFS था; बड़ी फ़ाइलें वापस पाने के लिए इसमें git lfs install चलाएँ",
  "a project is already being exported or brought in; try again when it's done": "एक प्रोजेक्ट पहले से एक्सपोर्ट हो रहा है या लाया जा रहा है; उसके पूरा होने पर फिर कोशिश करें",
};
// refusals with a name or number in them (design pass 12-04)
const E = [
  [/^a project named (.+) is already here; give it another name in the Name box$/, (_, n) => `${n} नाम का प्रोजेक्ट यहाँ पहले से है; "नाम" वाले खाने में इसे दूसरा नाम दें`],
  [/^made by a newer Hive \(format (.+)\); update this Hive first \(hive update\)$/, (_, v) => `यह नए Hive से बना है (फ़ॉर्मैट ${v}); पहले यह Hive अपडेट करें (hive update)`],
  [/^it unpacks to (\d+) MB and only (\d+) MB is free$/, (_, a, b) => `खोलने पर यह ${a} MB लेता है और सिर्फ़ ${b} MB खाली है`],
];
const er = e => { if (W[e]) return W[e]; for (const [re, f] of E) if (re.test(e)) return e.replace(re, f); return e; };   // the job's own error words, when they are these
export default {
  ...W,
  "New track": "नया ट्रैक",
  "Add track": "ट्रैक जोड़ें",
  "Agents on it": "इस पर एजेंट",
  "Working now": "अभी काम कर रहा है",
  "Not running now": "अभी नहीं चल रहा",
  "No chats yet. Start one with +.": "अभी कोई चैट नहीं। + से एक शुरू करें।",
  "A track is one piece of the work in this project. It shows as a lane here; start its first chat with its +.": "ट्रैक इस प्रोजेक्ट के काम का एक हिस्सा है। यह यहाँ एक लेन के रूप में दिखता है; इसकी पहली चैट इसके + से शुरू करें।",
  __patterns: [
    // D25: a track as a lane in the project (tracks.js newTrackDialog, the Agents on it line)
    [/^New track in (.+)$/, (_, n) => `${n} में नया ट्रैक`],
    [/^Add a track to (.+): a lane for one piece of work, with no chat until one starts in it$/, (_, n) => `${n} में एक ट्रैक जोड़ें: काम के एक हिस्से के लिए एक लेन, जिसमें तब तक कोई चैट नहीं जब तक कोई शुरू न हो`],
    [/^a track called (.+) is already in this project; pick another name$/, (_, n) => `इस प्रोजेक्ट में ${n} नाम का ट्रैक पहले से है; कोई और नाम चुनें`],
    [/^(\d+) agents? on it, (\d+) working now$/, (_, a, b) => `इस पर ${a} एजेंट, ${b === "1" ? "1 अभी काम कर रहा है" : b + " अभी काम कर रहे हैं"}`],
    [/^(\d+) agents? on it$/, (_, a) => `इस पर ${a} एजेंट`],
    [/^Exporting (.+?)(…?)$/, (_, n, d) => `${n} एक्सपोर्ट हो रहा है` + d],
    [/^Bringing in (.+?)(…?)$/, (_, n, d) => `${n} लाया जा रहा है` + d],
    [/^(.+) is downloading\. Bring it in on the other Hive with "Bring in a project", here in its Settings\.$/, (_, f) => `${f} डाउनलोड हो रहा है। दूसरे Hive की सेटिंग्स में "प्रोजेक्ट लाएँ" से इसे लाएँ।`],
    [/^(.+) wasn't exported: (.+)$/, (_, n, x) => { const e = er(x); return `${n} एक्सपोर्ट नहीं हुआ: ${e}`; }],
    [/^Brought in as (.+): it's in Projects now\.$/, (_, n) => `${n} के नाम से लाया गया: अब यह प्रोजेक्ट में है।`],
    [/^(.+) wasn't brought in: (.+)$/, (_, n, x) => { const e = er(x); return `${n} नहीं लाया जा सका: ${e}`; }],
    // the lines under What it did: core/projmove.py's own output (design pass 12-04)
    [/^exported (.+?): (\d+) files( and its git history)?$/, (_, n, c, g) => `${n} एक्सपोर्ट हुआ: ${c} फ़ाइलें${g ? " और इसका git इतिहास" : ""}`],
    [/^brought in (.+?): (\d+) files(?:, git at ([0-9a-f]+))?$/, (_, n, c, h) => `${n} लाया गया: ${c} फ़ाइलें${h ? ", git " + h + " पर" : ""}`],
    [/^left out: (\d+) links, (\d+) other special files \(a zip holds plain files only\)$/, (_, a, b) => `छोड़ दिए गए: ${a} लिंक, ${b} दूसरी ख़ास फ़ाइलें (zip में सिर्फ़ सामान्य फ़ाइलें होती हैं)`],
    [/^left out, as commands from elsewhere: (\d+) git hooks, (\d+) \.git\/config settings \(remotes and branches kept\)$/, (_, a, b) => `बाहर से आए कमांड होने के कारण छोड़ दिए गए: ${a} git हुक, .git/config की ${b} सेटिंग्स (रिमोट और ब्रांच रखे गए)`],
    [/^left out: (\d+) submodules; run git submodule update --init in it to fetch them again$/, (_, a) => `छोड़ दिए गए: ${a} सबमॉड्यूल; उन्हें फिर लाने के लिए इसमें git submodule update --init चलाएँ`],
    [/^note: the export was made at ([0-9a-f]+)$/, (_, h) => `नोट: एक्सपोर्ट ${h} पर बना था`],
  ],
};
