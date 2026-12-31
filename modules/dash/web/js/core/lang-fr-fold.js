// fr: a conversation's folds (comms.js foldWords, foldRow); design pass 2026-12-04 #13 (ui-redesign R-1203-o).
// "3 messages between Agent A and Agent B", "Hide 1 update from Agent C": the names as the message heads say them (Agent X), the rest kept.
const W = {
  "to": "à",
  "Fold them back into one line": "Les replier sur une ligne",
  "Show them here": "Les afficher ici",
  // Start, step 1: the plan line (js/views/start.js noPlanLine; nightly 2026-12-04).
  "No plan yet? Agents need a paid one:": "Pas encore d'abonnement ? Les agents en ont besoin d'un payant :",
  "No plan yet? Your Hive needs a paid one:": "Pas encore d'abonnement ? Ton Hive en a besoin d'un payant :",
  "Claude Pro or Max": "Claude Pro ou Max",
  ". Sign in once you have it.": ". Connectez-vous une fois que vous l'avez.",
  "ChatGPT Plus or Pro": "ChatGPT Plus ou Pro",
  ", or an API key with credit from": ", ou une clé d'API avec du crédit chez",
  "or": "ou",
  ". Any one of them is enough.": ". N'importe lequel suffit.",
  "Anthropic": "Anthropic",
  "OpenRouter": "OpenRouter",
  // Share this result: the share-link notices (js/ui/share.js; nightly 2026-12-05).
  "Email it": "Envoyer par e-mail",
  "Not done": "Non effectué",
  "Add at least one email": "Ajoutez au moins une adresse e-mail",
  "Link made and copied.": "Lien créé et copié.",
  "Link made.": "Lien créé.",
  "Anyone who has it can read the page.": "Toute personne qui l'a peut lire la page.",
  "Send it with Email it; only those emails can open it.": "Envoyez-le avec Envoyer par e-mail ; seules ces adresses peuvent l'ouvrir.",
  "It shows the conversation as it is now; Turn off ends it.": "Il montre la conversation telle qu'elle est maintenant ; Désactiver y met fin.",
};
const nm = w => w.replace(/\bAgent ([A-Z]{1,2})\b/g, "Agent $1").replace(/ and /g, " et ");
const N = (n, k) => k === "u" ? (n === 1 ? "1 mise à jour" : `${n} mises à jour`) : (n === 1 ? "1 message" : `${n} messages`);
const say = (n, k, x, w) => N(n, k) + (x === "between agents" ? " entre agents" : x === "behind the scenes" ? " en coulisses" : w ? (x === "between" ? " entre " : " de ") + nm(w) : "");
const fold = (h, n, k, x, w) => (h ? "Masquer " : "") + say(n, k, x, w);
export default {
  ...W,
  "All projects": "Tous les projets",
  "Today and yesterday": "Aujourd'hui et hier",
  "What moved today and yesterday, by project. Click a project's name for the whole picture.": "Ce qui a bougé aujourd'hui et hier, par projet. Clique sur le nom d'un projet pour tout voir.",
  __patterns: [
    [/^(\d+) more tracks$/, "$1 pistes de plus"],   // a project's fold of tracks at phone width (tracks.js trackBlocks, design pass 1220 #6); n is always 2 or more
    [/^(\d+) more projects$/, "$1 projets de plus"],   // the home's days past the first few projects (ui/homedays.js); 2 or more
    [/^(\d+) more chats$/, "$1 chats de plus"],   // a project's other chats that day (ui/homedays.js); 2 or more
    [/^1 more chat$/, "1 chat de plus"], [/^(\d+) chats had new messages$/, "$1 chats ont reçu de nouveaux messages"], [/^had new messages\.$/, "a reçu de nouveaux messages."], [/^Machine notices$/, "Avis du système"],
    // the title's orange dot (comms.js titleBtn, design pass #15): its count, on hover and to a screen reader
    [/^(\d+) hidden: open for the way to show them$/, (_, n) => `${n} messages masqués : ouvrez pour voir comment les afficher`],
    [/^(Hide )?(\d+) (?:(message|update)s?)(?: (between agents|behind the scenes)| (between|from) (.+))?$/, (_, h, n, k, a, b, w) => fold(!!h, +n, k === "update" ? "u" : "m", a || b, w)],
  ],
};
