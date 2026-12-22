// de: Rules and judgement, the part of a chat's side panel that shows what its agents were told, decided and were stopped on (js/preview/told.js). Exact English keys.
const N = n => Number(n.replace(/,/g, "")).toLocaleString("de-DE");
const SELF = {
  "Rules and judgement": "Regeln und eigenes Urteil",
  "Told at the start": "Zu Beginn gesagt",
  "Decided without asking": "Ohne Rückfrage entschieden",
  "Stopped by a check": "Von einer Prüfung gestoppt",
  "From the page every agent starts with": "Von der Seite, mit der jeder Agent beginnt",
  "From the agents' memory list": "Aus der Merkliste der Agenten",
  "From the message that started it": "Aus der Nachricht, die ihn gestartet hat",
  "The check on posts": "Die Prüfung seiner Beiträge",
  "The check on waiting": "Die Prüfung beim Warten",
  "The GitHub block list": "Die GitHub-Sperrliste",
  "The check for new messages": "Die Prüfung auf neue Nachrichten",
  "The check at the end of a turn": "Die Prüfung am Ende einer Runde",
  "A check": "Eine Prüfung",
  "Change this": "Das ändern",
  "Start a chat about changing this. Nothing is sent until you press Send.": "Beginnt einen Chat, um das zu ändern. Nichts wird gesendet, bis du auf „Senden“ drückst.",
  "Couldn't load these.": "Konnten nicht geladen werden.",
  __patterns: [
    [/^(up to )?([\d,]+) rules?, ([\d,]+) hard limits?$/, (_, u, r, l) => `${u ? "bis zu " : ""}` + (r === "1" ? `${N(r)} Regel` : `${N(r)} Regeln`) + ", " + (l === "1" ? `${N(l)} feste Grenze` : `${N(l)} feste Grenzen`)],
    [/^([\d,]+) hard limits?$/, (_, n) => (n === "1" ? `${N(n)} feste Grenze` : `${N(n)} feste Grenzen`)],
    [/^([\d,]+) rules? on how to act$/, (_, n) => (n === "1" ? `${N(n)} Regel zum Vorgehen` : `${N(n)} Regeln zum Vorgehen`)],
    [/^([\d,]+) lines? on how things work here$/, (_, n) => (n === "1" ? `${N(n)} Zeile dazu, wie es hier läuft` : `${N(n)} Zeilen dazu, wie es hier läuft`)],
    [/^([\d,]+) lines? not sorted yet$/, (_, n) => (n === "1" ? `${N(n)} Zeile noch nicht einsortiert` : `${N(n)} Zeilen noch nicht einsortiert`)],
    [/^([\d,]+) words? in all(?:, with ([\d,]+) facts? about you)?$/, (_, n, f) => (n === "1" ? `${N(n)} Wort insgesamt` : `${N(n)} Wörter insgesamt`) + (f ? (f === "1" ? `, darunter ${N(f)} Angabe über dich` : `, darunter ${N(f)} Angaben über dich`) : "")],
    [/^([\d,]+) things?$/, (_, n) => (n === "1" ? `${N(n)} Sache` : `${N(n)} Sachen`)],
    [/^([\d,]+) times?$/, (_, n) => `${N(n)} Mal`],
    [/^And ([\d,]+) earlier agents?$/, (_, n) => (n === "1" ? `Und ${N(n)} früherer Agent` : `Und ${N(n)} frühere Agenten`)],
  ],
};
export default SELF;
