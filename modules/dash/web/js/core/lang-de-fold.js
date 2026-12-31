// de: a conversation's folds (comms.js foldWords, foldRow); design pass 2026-12-04 #13 (ui-redesign R-1203-o).
// "3 messages between Agent A and Agent B", "Hide 1 update from Agent C": the names as the message heads say them (Agent X), the rest kept.
const W = {
  "to": "an",
  "Fold them back into one line": "Wieder in eine Zeile falten",
  "Show them here": "Hier anzeigen",
  // Start, step 1: the plan line (js/views/start.js noPlanLine; nightly 2026-12-04).
  "No plan yet? Agents need a paid one:": "Noch kein Abo? Agenten brauchen ein bezahltes:",
  "No plan yet? Your Hive needs a paid one:": "Noch kein Abo? Dein Hive braucht ein bezahltes:",
  "Claude Pro or Max": "Claude Pro oder Max",
  ". Sign in once you have it.": ". Melde dich an, sobald du es hast.",
  "ChatGPT Plus or Pro": "ChatGPT Plus oder Pro",
  ", or an API key with credit from": ", oder einen API-Schlüssel mit Guthaben bei",
  "or": "oder",
  ". Any one of them is enough.": ". Eines davon genügt.",
  "Anthropic": "Anthropic",
  "OpenRouter": "OpenRouter",
  // Share this result: the share-link notices (js/ui/share.js; nightly 2026-12-05).
  "Email it": "Per E-Mail senden",
  "Not done": "Nicht erledigt",
  "Add at least one email": "Mindestens eine E-Mail-Adresse angeben",
  "Link made and copied.": "Link erstellt und kopiert.",
  "Link made.": "Link erstellt.",
  "Anyone who has it can read the page.": "Wer ihn hat, kann die Seite lesen.",
  "Send it with Email it; only those emails can open it.": "Senden Sie ihn mit Per E-Mail senden; nur diese Adressen können ihn öffnen.",
  "It shows the conversation as it is now; Turn off ends it.": "Er zeigt das Gespräch, wie es jetzt ist; Ausschalten beendet ihn.",
};
const nm = w => w.replace(/\bAgent ([A-Z]{1,2})\b/g, "Agent $1").replace(/ and /g, " und ");
const N = (n, k) => k === "u" ? (n === 1 ? "1 Aktualisierung" : `${n} Aktualisierungen`) : (n === 1 ? "1 Nachricht" : `${n} Nachrichten`);
const say = (n, k, x, w) => N(n, k) + (x === "between agents" ? " zwischen Agenten" : x === "behind the scenes" ? " hinter den Kulissen" : w ? (x === "between" ? " zwischen " : " von ") + nm(w) : "");
const fold = (h, n, k, x, w) => say(n, k, x, w) + (h ? " ausblenden" : "");
export default {
  ...W,
  "All projects": "Alle Projekte",
  "Today and yesterday": "Heute und gestern",
  "What moved today and yesterday, by project. Click a project's name for the whole picture.": "Was sich heute und gestern bewegt hat, nach Projekt. Klicke auf den Namen eines Projekts, um das ganze Bild zu sehen.",
  __patterns: [
    [/^(\d+) more tracks$/, "$1 weitere Spuren"],   // a project's fold of tracks at phone width (tracks.js trackBlocks, design pass 1220 #6); n is always 2 or more
    [/^(\d+) more projects$/, "$1 weitere Projekte"],   // the home's days past the first few projects (ui/homedays.js); 2 or more
    [/^(\d+) more chats$/, "$1 weitere Chats"],   // a project's other chats that day (ui/homedays.js); 2 or more
    [/^1 more chat$/, "1 weiterer Chat"], [/^(\d+) chats had new messages$/, "$1 Chats hatten neue Nachrichten"], [/^had new messages\.$/, "hatte neue Nachrichten."], [/^Machine notices$/, "Hinweise des Systems"],
    // the title's orange dot (comms.js titleBtn, design pass #15): its count, on hover and to a screen reader
    [/^(\d+) hidden: open for the way to show them$/, (_, n) => `${n} Nachrichten ausgeblendet: öffnen, um zu sehen, wie man sie zeigt`],
    [/^(Hide )?(\d+) (?:(message|update)s?)(?: (between agents|behind the scenes)| (between|from) (.+))?$/, (_, h, n, k, a, b, w) => fold(!!h, +n, k === "update" ? "u" : "m", a || b, w)],
  ],
};
