// it: a conversation's folds (comms.js foldWords, foldRow); design pass 2026-12-04 #13 (ui-redesign R-1203-o).
// "3 messages between Agent A and Agent B", "Hide 1 update from Agent C": the names as the message heads say them (Agent X), the rest kept.
const W = {
  "to": "a",
  "Fold them back into one line": "Ripiegali in una riga",
  "Show them here": "Mostrali qui",
  // Start, step 1: the plan line (js/views/start.js noPlanLine; nightly 2026-12-04).
  "No plan yet? Agents need a paid one:": "Ancora nessun piano? Gli agenti ne richiedono uno a pagamento:",
  "No plan yet? Your Hive needs a paid one:": "Ancora nessun piano? Il tuo Hive ne richiede uno a pagamento:",
  "Claude Pro or Max": "Claude Pro o Max",
  ". Sign in once you have it.": ". Accedi quando ce l'hai.",
  "ChatGPT Plus or Pro": "ChatGPT Plus o Pro",
  ", or an API key with credit from": ", o una chiave API con credito da",
  "or": "o",
  ". Any one of them is enough.": ". Ne basta uno qualsiasi.",
  "Anthropic": "Anthropic",
  "OpenRouter": "OpenRouter",
  // Share this result: the share-link notices (js/ui/share.js; nightly 2026-12-05).
  "Email it": "Invia per email",
  "Not done": "Non fatto",
  "Add at least one email": "Aggiungi almeno un'email",
  "Link made and copied.": "Link creato e copiato.",
  "Link made.": "Link creato.",
  "Anyone who has it can read the page.": "Chiunque lo abbia può leggere la pagina.",
  "Send it with Email it; only those emails can open it.": "Invialo con Invia per email; solo quegli indirizzi possono aprirlo.",
  "It shows the conversation as it is now; Turn off ends it.": "Mostra la conversazione com'è ora; Disattiva lo chiude.",
};
const nm = w => w.replace(/\bAgent ([A-Z]{1,2})\b/g, "Agente $1").replace(/ and /g, " e ");
const N = (n, k) => k === "u" ? (n === 1 ? "1 aggiornamento" : `${n} aggiornamenti`) : (n === 1 ? "1 messaggio" : `${n} messaggi`);
const say = (n, k, x, w) => N(n, k) + (x === "between agents" ? " tra agenti" : x === "behind the scenes" ? " dietro le quinte" : w ? (x === "between" ? " tra " : " da ") + nm(w) : "");
const fold = (h, n, k, x, w) => (h ? "Nascondi " : "") + say(n, k, x, w);
export default {
  ...W,
  "All projects": "Tutti i progetti",
  "Today and yesterday": "Oggi e ieri",
  "What moved today and yesterday, by project. Click a project's name for the whole picture.": "Cosa si è mosso oggi e ieri, per progetto. Fai clic sul nome di un progetto per vedere tutto.",
  __patterns: [
    [/^(\d+) more tracks$/, "Altre $1 tracce"],   // a project's fold of tracks at phone width (tracks.js trackBlocks, design pass 1220 #6); n is always 2 or more
    [/^(\d+) more projects$/, "Altri $1 progetti"],   // the home's days past the first few projects (ui/homedays.js); 2 or more
    [/^(\d+) more chats$/, "Altre $1 chat"],   // a project's other chats that day (ui/homedays.js); 2 or more
    [/^1 more chat$/, "1 altra chat"], [/^(\d+) chats had new messages$/, "$1 chat hanno avuto nuovi messaggi"], [/^had new messages\.$/, "ha avuto nuovi messaggi."], [/^Machine notices$/, "Avvisi del sistema"],
    // the title's orange dot (comms.js titleBtn, design pass #15): its count, on hover and to a screen reader
    [/^(\d+) hidden: open for the way to show them$/, (_, n) => `${n} messaggi nascosti: apri per vedere come mostrarli`],
    [/^(Hide )?(\d+) (?:(message|update)s?)(?: (between agents|behind the scenes)| (between|from) (.+))?$/, (_, h, n, k, a, b, w) => fold(!!h, +n, k === "update" ? "u" : "m", a || b, w)],
  ],
};
