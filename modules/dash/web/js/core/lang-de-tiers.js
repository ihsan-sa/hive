// de: the two ways to pause and a tier's usage levels (ui/worktiers.js), the words Spanish has in lang-es-tiers.js; product-test, 2026-12-17.
// Exact English keys, as in lang-es.js; __patterns for a level's choice with its share of the week. Merged in lang.js.
export default {
  "Pause gently": "Sanft pausieren",
  "Stop now": "Jetzt anhalten",
  "pause gently": "sanft pausieren",
  "stop now": "jetzt anhalten",
  "pausing gently": "pausiert sanft",
  "How": "Wie",
  "Nothing new starts. A message you write still starts one. Resume picks work up where it stopped.": "Nichts Neues startet. Eine Nachricht von dir startet weiterhin eine. Fortsetzen macht dort weiter, wo die Arbeit stehen blieb.",
  "An agent at work ends its turn at its next step, after one line on where it stood.": "Ein arbeitender Agent beendet seinen Zug beim nächsten Schritt, nach einer Zeile dazu, wo er stand.",
  "All work is pausing gently until you resume it.": "Alle Arbeit pausiert sanft, bis du sie fortsetzt.",
  "All work is stopped until you resume it.": "Alle Arbeit ist angehalten, bis du sie fortsetzt.",
  "To pause one focus or conversation instead, use its own menu. Settings, Work tiers can also pause or stop a tier by itself at a share of the week's usage.": "Um nur einen Fokus oder ein Gespräch zu pausieren, nutze dessen eigenes Menü. Einstellungen, Arbeitsstufen kann eine Stufe auch von selbst bei einem Anteil der Wochennutzung pausieren oder anhalten.",
  "No usage level to pause gently": "Keine Nutzungsgrenze zum sanften Pausieren",
  "No usage level to stop now": "Keine Nutzungsgrenze zum sofortigen Anhalten",
  "Past this share of the week's usage, the tier pauses gently: agents finish to a good stopping point": "Über diesem Anteil der Wochennutzung pausiert die Stufe sanft: Agenten arbeiten bis zu einem guten Haltepunkt",
  "Past this share of the week's usage, the tier stops now: agents end their turn at their next step": "Über diesem Anteil der Wochennutzung hält die Stufe jetzt an: Agenten beenden ihren Zug beim nächsten Schritt",
  __patterns: [
    [/^Pause gently at (\d+)% of the week$/, "Sanft pausieren bei $1 % der Woche"],
    [/^Stop now at (\d+)% of the week$/, "Jetzt anhalten bei $1 % der Woche"],
  ],
};
