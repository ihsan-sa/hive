// it: the two ways to pause and a tier's usage levels (ui/worktiers.js), the words Spanish has in lang-es-tiers.js; product-test, 2026-12-17.
// Exact English keys, as in lang-es.js; __patterns for a level's choice with its share of the week. Merged in lang.js.
export default {
  "Take it back and choose again": "Ritira la risposta e scegli di nuovo",
  "finishing up": "sta finendo",
  "Pause gently": "Pausa graduale",
  "Stop now": "Ferma ora",
  "pause gently": "mettere in pausa con calma",
  "stop now": "fermare ora",
  "pausing gently": "in pausa graduale",
  "How": "Come",
  "Nothing new starts. A message you write still starts one. Resume picks work up where it stopped.": "Non parte niente di nuovo. Un messaggio che scrivi ne avvia comunque uno. Riprendi riparte da dove il lavoro si era fermato.",
  "An agent at work ends its turn at its next step, after one line on where it stood.": "Un agente al lavoro termina il suo turno al passo successivo, dopo una riga su dove era arrivato.",
  "All work is pausing gently until you resume it.": "Tutto il lavoro va in pausa con calma finché non lo riprendi.",
  "All work is stopped until you resume it.": "Tutto il lavoro è fermo finché non lo riprendi.",
  "To pause one focus or conversation instead, use its own menu. Settings, Work tiers can also pause or stop a tier by itself at a share of the week's usage.": "Per mettere in pausa un solo focus o una conversazione, usa il suo menu. Impostazioni, Livelli di lavoro può anche mettere in pausa o fermare un livello da solo a una quota dell'uso della settimana.",
  "No usage level to pause gently": "Nessuna soglia d'uso per la pausa graduale",
  "No usage level to stop now": "Nessuna soglia d'uso per fermare ora",
  "Past this share of the week's usage, the tier pauses gently: agents finish to a good stopping point": "Oltre questa quota dell'uso della settimana, il livello va in pausa con calma: gli agenti arrivano a un buon punto di arresto",
  "Past this share of the week's usage, the tier stops now: agents end their turn at their next step": "Oltre questa quota dell'uso della settimana, il livello si ferma ora: gli agenti terminano il turno al passo successivo",
  // an automatic usage pause (core/tiers.py usage_levels) and its Resume: design pass 1218 #1
  "Paused by usage": "In pausa per l'uso",
  "Resume anyway": "Riprendi comunque",
  "It runs past its usage level until usage next drops back under it": "Continua oltre la sua soglia d'uso finché l'uso non torna sotto",
  "usage passed this tier's level, so nothing new starts; it runs again by itself once usage is back under": "l'uso ha superato la soglia di questo livello, quindi non parte nulla di nuovo; riparte da solo quando l'uso torna sotto",
  // design pass 1218 #2, #3: the labels over a tier's stop point and levels, and the Stop now ask
  "Start nothing new past": "Niente di nuovo oltre",
  "Pause gently past": "Pausa dolce oltre",
  "Stop now past": "Ferma subito oltre",
  __patterns: [
    [/^Pause gently at (\d+)% of the week$/, "Pausa graduale al $1% della settimana"],
    [/^Stop now at (\d+)% of the week$/, "Ferma ora al $1% della settimana"],
  ],
};
