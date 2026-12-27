// de: how your plans are used and when they run out (ui/plans.js, views/usage.js), thread 122318389782, 2026-12-23.
// Same rules as lang-de.js: exact English keys, and patterns for the lines built with a name, a time or a share of the week.
const at = w => (/^\d/.test(w) ? "um " + w : "am " + w.replace(/ (\d+:\d+)$/, " um $1"));   // "20:00" or "Fr. 20:00"
const WHO = { "Used one after another, your plans": "Nacheinander genutzt,", "Used side by side, your plans": "Nebeneinander genutzt,", "The one plan in use": "Der einzige genutzte Tarif", "Your plan": "Dein Tarif", "Your plans": "Deine Tarife" };
export default {
  "How your plans are used": "So werden deine Tarife genutzt",
  "All at once": "Alle gleichzeitig",
  "Each new agent starts on the plan with the most room left this week, so your plans are used side by side.": "Jeder neue Agent startet in dem Tarif, der diese Woche am meisten Spielraum hat. So werden deine Tarife nebeneinander genutzt.",
  "One after another": "Einer nach dem anderen",
  "Agents start on the first plan that has room, and move to the next when it is used up.": "Agenten starten im ersten Tarif mit Spielraum und wechseln zum nächsten, wenn er aufgebraucht ist.",
  "Your plans, first used first": "Deine Tarife in der Reihenfolge, in der sie genutzt werden",
  "That wasn't saved, so your plans are used as before.": "Das wurde nicht gespeichert, deine Tarife werden also wie bisher genutzt.",
  "No run-out time yet: its pace isn't known": "Noch nicht absehbar, wann er aufgebraucht ist: Sein Tempo ist nicht bekannt",
  "Isn't being used": "Wird nicht genutzt",
  "Used up until it resets": "Aufgebraucht bis zum Zurücksetzen",
  "None of your plans is being used.": "Keiner deiner Tarife wird genutzt.",
  "Your plan isn't being used.": "Dein Tarif wird nicht genutzt.",
  "No run-out time yet: the pace isn't known.": "Noch nicht absehbar, wann alles aufgebraucht ist: Das Tempo ist nicht bekannt.",
  // pieces of the sentences below (allRuns), never alone on the page
  "The one plan in use": "Der einzige genutzte Tarif",
  "Your plans have": "Deine Tarife",
  "one after another": "nacheinander",
  "side by side": "nebeneinander",
  "run out": "aufgebraucht",
  "the first": "der erste",
  "it resets": "er zurückgesetzt wird",
  "they reset, the last one": "der letzte zurückgesetzt wird",
  // the usage page's graph (ui/usagegraph.js)
  "No history yet: it fills in as the accounts are read.": "Noch kein Verlauf: Er füllt sich, sobald die Konten gelesen werden.",
  "Plans": "Tarife",
  "View as a table": "Als Tabelle zeigen",
  "View as a graph": "Als Diagramm zeigen",
  "Work done": "Geleistete Arbeit",
  "How full each plan's week is": "Wie voll die Woche jedes Tarifs ist",
  "Together": "Zusammen",
  "No work": "Keine Arbeit",
  __patterns: [
    [/^(\S+) comes back first, (.+)\.$/, (_, n, w) => `${n} ist als Erster ${at(w)} wieder da.`],
    [/^It comes back in full ([^,]+)\.$/, (_, w) => `Er ist ${at(w)} wieder ganz verfügbar.`],
    // one plan's line (planRuns)
    [/^Used up until it resets (.+)$/, (_, w) => `Aufgebraucht bis zum Zurücksetzen ${at(w)}`],
    [/^Runs out (.+) at this pace(?:, at its (\d+)% line)?$/, (_, w, p) => `Ist bei diesem Tempo ${at(w)} aufgebraucht${p ? `, an seiner Stopplinie von ${p} %` : ""}`],
    [/^Won't run out: about (\d+)% left when it resets (.+)$/, (_, p, w) => `Reicht aus: Beim Zurücksetzen ${at(w)} sind noch etwa ${p} % übrig`],
    // all the plans together (allRuns)
    [/^(Your plans|The one plan in use|Your plan) (have|has) run out(?:; (?:the first|it) resets (.+))?\.$/, (_, who, n, w) => `${WHO[who]} ${n === "have" ? "sind" : "ist"} aufgebraucht${w ? `; ${n === "have" ? "der erste" : "er"} wird ${at(w)} zurückgesetzt` : ""}.`],
    [/^(Used .+, your plans|The one plan in use|Your plan) (runs?) out (.+) at this pace\.$/, (_, who, n, w) => `${WHO[who]} ${n === "run" ? "sind deine Tarife" : "ist"} bei diesem Tempo ${at(w)} aufgebraucht.`],
    [/^(Used .+, your plans|The one plan in use|Your plan) won't run out at this pace: about (\d+)% is left when (they reset, the last one|it resets) (.+)\.$/, (_, who, p, n, w) => n === "it resets"
      ? `${WHO[who]} reicht bei diesem Tempo aus: Wenn er ${at(w)} zurückgesetzt wird, sind noch etwa ${p} % übrig.` : `${WHO[who]} reichen deine Tarife bei diesem Tempo aus: Wenn der letzte ${at(w)} zurückgesetzt wird, sind noch etwa ${p} % übrig.`],
    // the page's first line (usageAnswer)
    [/^No login has room, so nothing new starts\.(?: The first to reset is (.+), in (.+)\.)?$/, (_, l, d) => `Kein Login hat Spielraum, es startet also nichts Neues.${l ? ` Als Erstes wird ${l} zurückgesetzt, in ${d}.` : ""}`],
    [/^(?:Only (\S+)|(\d+) of (\d+) logins) can take new runs\.(?: (.+) (are|is) at (\d+)% of the 5-hour limit\.)?$/, (_, one, n, m, hot, v, p) => `${one ? `Nur ${one} kann` : `${n} von ${m} Logins können`} neue Läufe annehmen.${hot ? ` ${hot} ${v === "are" ? "sind" : "ist"} bei ${p} % des 5-Stunden-Limits.` : ""}`],
    // the list in your order, and turning an account on again
    [/^Move (.+) up$/, "$1 nach oben verschieben"],
    [/^Move (.+) down$/, "$1 nach unten verschieben"],
    [/^(.+) is now number (\d+) of (\d+)$/, "$1 ist jetzt Nummer $2 von $3"],
    [/^The starter can use (.+) again\. New runs go to the first account in your order that has room\.$/, "Der Starter kann $1 wieder nutzen. Neue Läufe gehen an das erste Konto in deiner Reihenfolge, das Spielraum hat."],
    // where agents stop on Codex, and the person's own line (usage.js agentsLine, actions.js askProviderLine)
    [/^Agents (?:stop at ([\d.]+)%|stopped at ([\d.]+)% and start again (.+))\. What you ask runs up to ([\d.]+)%\.$/, (_, a, b, w, s) => (w ? `Die Agenten haben bei ${b} % gestoppt und starten ${at(w)} wieder.` : `Agenten stoppen bei ${a} %.`) + ` Was du selbst anfragst, läuft bis ${s} %.`],
    [/^Agents stop at ([\d.]+)%\. This line is for what you ask\.$/, "Agenten stoppen bei $1 %. Diese Linie gilt für das, was du selbst anfragst."],
    // the usage page's graph: what the work came to
    [/^(\$[\d.,\s]+) at list prices$/, "$1 zu Listenpreisen"],
    [/^(\$[\d.,\s]+) at list prices, last 7 days$/, "$1 zu Listenpreisen, letzte 7 Tage"],
    [/^Work done: (\$[\d.,\s]+) today, (\$[\d.,\s]+) since Monday, at API list prices\. The plans cost the same whatever this says\.$/, "Geleistete Arbeit: $1 heute, $2 seit Montag, zu API-Listenpreisen. Deine Tarife kosten gleich viel, egal was hier steht."],
    [/^Together (\$[\d.,\s]+)$/, "Zusammen $1"],
    [/^Other (\$[\d.,\s]+)$/, "Andere $1"],
  ],
};
