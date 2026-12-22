// it: Rules and judgement, the part of a chat's side panel that shows what its agents were told, decided and were stopped on (js/preview/told.js). Exact English keys.
const N = n => Number(n.replace(/,/g, "")).toLocaleString("it-IT");
const SELF = {
  "Rules and judgement": "Regole e giudizio",
  "Told at the start": "Detto all'inizio",
  "Decided without asking": "Deciso senza chiedere",
  "Stopped by a check": "Fermato da un controllo",
  "From the page every agent starts with": "Dalla pagina con cui inizia ogni agente",
  "From the agents' memory list": "Dall'elenco di memoria degli agenti",
  "From the message that started it": "Dal messaggio che lo ha avviato",
  "The check on posts": "Il controllo su ciò che pubblica",
  "The check on waiting": "Il controllo sulle attese",
  "The GitHub block list": "L'elenco di blocco di GitHub",
  "The check for new messages": "Il controllo dei nuovi messaggi",
  "The check at the end of a turn": "Il controllo a fine turno",
  "A check": "Un controllo",
  "Change this": "Cambia questo",
  "Start a chat about changing this. Nothing is sent until you press Send.": "Apre una chat per cambiare questo. Non viene inviato nulla finché non premi Invia.",
  "Couldn't load these.": "Impossibile caricarle.",
  __patterns: [
    [/^(up to )?([\d,]+) rules?, ([\d,]+) hard limits?$/, (_, u, r, l) => `${u ? "fino a " : ""}` + (r === "1" ? `${N(r)} regola` : `${N(r)} regole`) + ", " + (l === "1" ? `${N(l)} limite rigido` : `${N(l)} limiti rigidi`)],
    [/^([\d,]+) hard limits?$/, (_, n) => (n === "1" ? `${N(n)} limite rigido` : `${N(n)} limiti rigidi`)],
    [/^([\d,]+) rules? on how to act$/, (_, n) => (n === "1" ? `${N(n)} regola su come agire` : `${N(n)} regole su come agire`)],
    [/^([\d,]+) lines? on how things work here$/, (_, n) => (n === "1" ? `${N(n)} riga su come funzionano le cose qui` : `${N(n)} righe su come funzionano le cose qui`)],
    [/^([\d,]+) lines? not sorted yet$/, (_, n) => (n === "1" ? `${N(n)} riga non ancora classificata` : `${N(n)} righe non ancora classificate`)],
    [/^([\d,]+) words? in all(?:, with ([\d,]+) facts? about you)?$/, (_, n, f) => (n === "1" ? `${N(n)} parola in tutto` : `${N(n)} parole in tutto`) + (f ? (f === "1" ? `, con ${N(f)} fatto su di te` : `, con ${N(f)} fatti su di te`) : "")],
    [/^([\d,]+) things?$/, (_, n) => (n === "1" ? `${N(n)} cosa` : `${N(n)} cose`)],
    [/^([\d,]+) times?$/, (_, n) => (n === "1" ? `${N(n)} volta` : `${N(n)} volte`)],
    [/^And ([\d,]+) earlier agents?$/, (_, n) => (n === "1" ? `E ${N(n)} agente precedente` : `E ${N(n)} agenti precedenti`)],
  ],
};
export default SELF;
