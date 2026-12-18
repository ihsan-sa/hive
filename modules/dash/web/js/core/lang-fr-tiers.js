// fr: the two ways to pause and a tier's usage levels (ui/worktiers.js), the words Spanish has in lang-es-tiers.js; product-test, 2026-12-17.
// Exact English keys, as in lang-es.js; __patterns for a level's choice with its share of the week. Merged in lang.js.
export default {
  "Pause gently": "Pause en douceur",
  "Stop now": "Arrêter maintenant",
  "pause gently": "mettre en pause en douceur",
  "stop now": "arrêter maintenant",
  "pausing gently": "en pause en douceur",
  "How": "Comment",
  "Nothing new starts. A message you write still starts one. Resume picks work up where it stopped.": "Rien de nouveau ne démarre. Un message que vous écrivez en démarre toujours un. Reprendre relance le travail là où il s'est arrêté.",
  "An agent at work ends its turn at its next step, after one line on where it stood.": "Un agent au travail termine son tour à sa prochaine étape, après une ligne sur où il en était.",
  "All work is pausing gently until you resume it.": "Tout le travail se met en pause en douceur jusqu'à ce que vous le repreniez.",
  "All work is stopped until you resume it.": "Tout le travail est arrêté jusqu'à ce que vous le repreniez.",
  "To pause one focus or conversation instead, use its own menu. Settings, Work tiers can also pause or stop a tier by itself at a share of the week's usage.": "Pour mettre en pause une seule priorité ou conversation, utilisez son propre menu. Réglages, Niveaux de travail peut aussi mettre en pause ou arrêter un niveau tout seul à une part de l'usage de la semaine.",
  "No usage level to pause gently": "Aucun seuil d'usage pour mettre en pause en douceur",
  "No usage level to stop now": "Aucun seuil d'usage pour arrêter maintenant",
  "Past this share of the week's usage, the tier pauses gently: agents finish to a good stopping point": "Au-delà de cette part de l'usage de la semaine, le niveau se met en pause en douceur : les agents vont jusqu'à un bon point d'arrêt",
  "Past this share of the week's usage, the tier stops now: agents end their turn at their next step": "Au-delà de cette part de l'usage de la semaine, le niveau s'arrête maintenant : les agents terminent leur tour à leur prochaine étape",
  __patterns: [
    [/^Pause gently at (\d+)% of the week$/, "Pause en douceur à $1 % de la semaine"],
    [/^Stop now at (\d+)% of the week$/, "Arrêter maintenant à $1 % de la semaine"],
  ],
};
