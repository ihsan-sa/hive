// fr: how your plans are used and when they run out (ui/plans.js, views/usage.js), thread 122318389782, 2026-12-23.
// Same rules as lang-fr.js: exact English keys, and patterns for the lines built with a name, a time or a share of the week.
const at = w => (/^\d+:/.test(w) ? "à " + w : "le " + w.replace(/ (\d+:\d+)$/, " à $1"));   // "20:00" or "ven. 25 déc. 20:00"
const WHO = { "Used one after another, your plans": "Utilisés l'un après l'autre, tes abonnements", "Used side by side, your plans": "Utilisés en parallèle, tes abonnements", "The one plan in use": "Le seul abonnement utilisé", "Your plan": "Ton abonnement", "Your plans": "Tes abonnements" };
export default {
  "How your plans are used": "Comment tes abonnements sont utilisés",
  "All at once": "Tous à la fois",
  "Each new agent starts on the plan with the most room left this week, so your plans are used side by side.": "Chaque nouvel agent démarre sur l'abonnement qui a le plus de marge cette semaine ; tes abonnements servent donc en parallèle.",
  "One after another": "L'un après l'autre",
  "Agents start on the first plan that has room, and move to the next when it is used up.": "Les agents démarrent sur le premier abonnement qui a de la marge et passent au suivant quand il est épuisé.",
  "Your plans, first used first": "Tes abonnements, dans l'ordre où ils servent",
  "That wasn't saved, so your plans are used as before.": "Rien n'a été enregistré : tes abonnements sont utilisés comme avant.",
  "No run-out time yet: its pace isn't known": "On ne sait pas encore quand il s'épuise : son rythme n'est pas connu",
  "Isn't being used": "N'est pas utilisé",
  "Used up until it resets": "Épuisé jusqu'à sa réinitialisation",
  "None of your plans is being used.": "Aucun de tes abonnements n'est utilisé.",
  "Your plan isn't being used.": "Ton abonnement n'est pas utilisé.",
  "No run-out time yet: the pace isn't known.": "On ne sait pas encore quand ça s'épuise : le rythme n'est pas connu.",
  // pieces of the sentences below (allRuns), never alone on the page
  "The one plan in use": "Le seul abonnement utilisé",
  "Your plans have": "Tes abonnements",
  "one after another": "l'un après l'autre",
  "side by side": "en parallèle",
  "run out": "épuisés",
  "the first": "le premier",
  "it resets": "il se réinitialisera",
  "they reset, the last one": "ils se réinitialiseront, le dernier",
  // the usage page's graph (ui/usagegraph.js)
  "No history yet: it fills in as the accounts are read.": "Pas encore d'historique : il se remplit à mesure que les comptes sont lus.",
  "Plans": "Forfaits",
  "View as a table": "Afficher en tableau",
  "View as a graph": "Afficher en graphique",
  "Work done": "Travail effectué",
  "How full each plan's week is": "Part utilisée de la semaine de chaque forfait",
  "Together": "Ensemble",
  "No work": "Aucun travail",
  __patterns: [
    [/^(\S+) comes back first, (.+)\.$/, (_, n, w) => `${n} revient en premier, ${at(w)}.`],
    [/^It comes back in full ([^,]+)\.$/, (_, w) => `Il revient en entier ${at(w)}.`],
    // one plan's line (planRuns)
    [/^Used up until it resets (.+)$/, (_, w) => `Épuisé jusqu'à sa réinitialisation ${at(w)}`],
    [/^Runs out (.+) at this pace(?:, at its (\d+)% line)?$/, (_, w, p) => `S'épuise ${at(w)} à ce rythme${p ? `, à sa ligne d'arrêt de ${p} %` : ""}`],
    [/^Won't run out: about (\d+)% left when it resets (.+)$/, (_, p, w) => `Ne s'épuise pas : il restera environ ${p} % à sa réinitialisation ${at(w)}`],
    // all the plans together (allRuns)
    [/^(Your plans|The one plan in use|Your plan) (have|has) run out(?:; (?:the first|it) resets (.+))?\.$/, (_, who, n, w) => `${WHO[who]} ${n === "have" ? "sont épuisés" : "est épuisé"}${w ? ` ; ${n === "have" ? "le premier" : "il"} se réinitialise ${at(w)}` : ""}.`],
    [/^(Used .+, your plans|The one plan in use|Your plan) (runs?) out (.+) at this pace\.$/, (_, who, n, w) => `${WHO[who]} ${n === "run" ? "s'épuisent" : "s'épuise"} ${at(w)} à ce rythme.`],
    [/^(Used .+, your plans|The one plan in use|Your plan) won't run out at this pace: about (\d+)% is left when (they reset, the last one|it resets) (.+)\.$/, (_, who, p, n, w) => `${WHO[who]} ${n === "it resets" ? "ne s'épuise pas" : "ne s'épuisent pas"} à ce rythme : il restera environ ${p} % quand ${n === "it resets" ? "il se réinitialisera" : "ils se réinitialiseront, le dernier"} ${at(w)}.`],
    // the page's first line (usageAnswer)
    [/^No login has room, so nothing new starts\.(?: The first to reset is (.+), in (.+)\.)?$/, (_, l, d) => `Aucun compte n'a de marge, donc rien de nouveau ne démarre.${l ? ` Le premier à se réinitialiser est ${l}, dans ${d}.` : ""}`],
    [/^(?:Only (\S+)|(\d+) of (\d+) logins) can take new runs\.(?: (.+) (are|is) at (\d+)% of the 5-hour limit\.)?$/, (_, one, n, m, hot, v, p) => `${one ? `Seul ${one} peut` : `${n} comptes sur ${m} peuvent`} accepter de nouvelles exécutions.${hot ? ` ${hot} ${v === "are" ? "sont" : "est"} à ${p} % de la limite de 5 heures.` : ""}`],
    // the list in your order, and turning an account on again
    [/^Move (.+) up$/, "Monter $1"],
    [/^Move (.+) down$/, "Descendre $1"],
    [/^(.+) is now number (\d+) of (\d+)$/, "$1 est maintenant numéro $2 sur $3"],
    [/^The starter can use (.+) again\. New runs go to the first account in your order that has room\.$/, "Le démarreur peut de nouveau utiliser $1. Les nouvelles exécutions vont au premier compte de ton ordre qui a de la marge."],
    // where agents stop on Codex, and the person's own line (usage.js agentsLine, actions.js askProviderLine)
    [/^Agents (?:stop at ([\d.]+)%|stopped at ([\d.]+)% and start again (.+))\. What you ask runs up to ([\d.]+)%\.$/, (_, a, b, w, s) => (w ? `Les agents se sont arrêtés à ${b} % et reprennent ${at(w)}.` : `Les agents s'arrêtent à ${a} %.`) + ` Ce que tu demandes continue jusqu'à ${s} %.`],
    [/^Agents stop at ([\d.]+)%\. This line is for what you ask\.$/, "Les agents s'arrêtent à $1 %. Cette ligne vaut pour ce que tu demandes."],
    // the usage page's graph: what the work came to
    [/^(\$[\d.,\s]+) at list prices$/, "$1 aux tarifs publics"],
    [/^(\$[\d.,\s]+) at list prices, last 7 days$/, "$1 aux tarifs publics, 7 derniers jours"],
    [/^Work done: (\$[\d.,\s]+) today, (\$[\d.,\s]+) since Monday, at API list prices\. The plans cost the same whatever this says\.$/, "Travail effectué : $1 aujourd'hui, $2 depuis lundi, aux tarifs publics de l'API. Tes abonnements coûtent la même chose, quel que soit ce montant."],
    [/^Together (\$[\d.,\s]+)$/, "Ensemble $1"],
    [/^Other (\$[\d.,\s]+)$/, "Autres $1"],
  ],
};
