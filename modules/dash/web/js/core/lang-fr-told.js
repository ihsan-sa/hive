// fr: Rules and judgement, the part of a chat's side panel that shows what its agents were told, decided and were stopped on (js/preview/told.js). Exact English keys.
const N = n => Number(n.replace(/,/g, "")).toLocaleString("fr-FR");
const SELF = {
  "Rules and judgement": "Règles et jugement",
  "Told at the start": "Dit au départ",
  "Decided without asking": "Décidé sans demander",
  "Stopped by a check": "Arrêté par un contrôle",
  "From the page every agent starts with": "De la page avec laquelle chaque agent démarre",
  "From the agents' memory list": "De la liste de mémoire des agents",
  "From the message that started it": "Du message qui l'a lancé",
  "The check on posts": "Le contrôle de ce qu'il publie",
  "The check on waiting": "Le contrôle des attentes",
  "The GitHub block list": "La liste de blocage GitHub",
  "The check for new messages": "Le contrôle des nouveaux messages",
  "The check at the end of a turn": "Le contrôle en fin de tour",
  "A check": "Un contrôle",
  "Change this": "Modifier ceci",
  "Start a chat about changing this. Nothing is sent until you press Send.": "Ouvre un chat pour modifier ceci. Rien n'est envoyé tant que vous n'appuyez pas sur Envoyer.",
  "Couldn't load these.": "Impossible de les charger.",
  __patterns: [
    [/^(up to )?([\d,]+) rules?, ([\d,]+) hard limits?$/, (_, u, r, l) => `${u ? "jusqu'à " : ""}` + (r === "1" ? `${N(r)} règle` : `${N(r)} règles`) + ", " + (l === "1" ? `${N(l)} limite stricte` : `${N(l)} limites strictes`)],
    [/^([\d,]+) hard limits?$/, (_, n) => (n === "1" ? `${N(n)} limite stricte` : `${N(n)} limites strictes`)],
    [/^([\d,]+) rules? on how to act$/, (_, n) => (n === "1" ? `${N(n)} règle sur la façon d'agir` : `${N(n)} règles sur la façon d'agir`)],
    [/^([\d,]+) lines? on how things work here$/, (_, n) => (n === "1" ? `${N(n)} ligne sur le fonctionnement ici` : `${N(n)} lignes sur le fonctionnement ici`)],
    [/^([\d,]+) lines? not sorted yet$/, (_, n) => (n === "1" ? `${N(n)} ligne pas encore triée` : `${N(n)} lignes pas encore triées`)],
    [/^([\d,]+) words? in all(?:, with ([\d,]+) facts? about you)?$/, (_, n, f) => (n === "1" ? `${N(n)} mot en tout` : `${N(n)} mots en tout`) + (f ? (f === "1" ? `, dont ${N(f)} fait sur vous` : `, dont ${N(f)} faits sur vous`) : "")],
    [/^([\d,]+) things?$/, (_, n) => (n === "1" ? `${N(n)} chose` : `${N(n)} choses`)],
    [/^([\d,]+) times?$/, (_, n) => `${N(n)} fois`],
    [/^And ([\d,]+) earlier agents?$/, (_, n) => (n === "1" ? `Et ${N(n)} agent précédent` : `Et ${N(n)} agents précédents`)],
  ],
};
export default SELF;
