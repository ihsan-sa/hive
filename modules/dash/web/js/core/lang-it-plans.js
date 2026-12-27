// it: how your plans are used and when they run out (ui/plans.js, views/usage.js), thread 122318389782, 2026-12-23.
// Same rules as lang-it.js: exact English keys, and patterns for the lines built with a name, a time or a share of the week.
const at = w => w.replace(/(\d+:\d+)$/, (_, c) => (/^1:/.test(c) ? "all'" : "alle ") + c);   // "20:00" or "ven 25 dic 20:00"
const WHO = { "Used one after another, your plans": "Usati uno dopo l'altro, i tuoi piani", "Used side by side, your plans": "Usati in parallelo, i tuoi piani", "The one plan in use": "L'unico piano in uso", "Your plan": "Il tuo piano", "Your plans": "I tuoi piani" };
export default {
  "How your plans are used": "Come vengono usati i tuoi piani",
  "All at once": "Tutti insieme",
  "Each new agent starts on the plan with the most room left this week, so your plans are used side by side.": "Ogni nuovo agente parte sul piano con più margine questa settimana, così i tuoi piani vengono usati in parallelo.",
  "One after another": "Uno dopo l'altro",
  "Agents start on the first plan that has room, and move to the next when it is used up.": "Gli agenti partono sul primo piano che ha margine e passano al successivo quando si esaurisce.",
  "Your plans, first used first": "I tuoi piani, nell'ordine in cui vengono usati",
  "That wasn't saved, so your plans are used as before.": "Non è stato salvato, quindi i tuoi piani vengono usati come prima.",
  "No run-out time yet: its pace isn't known": "Non si sa ancora quando si esaurisce: il suo ritmo non è noto",
  "Isn't being used": "Non viene usato",
  "Used up until it resets": "Esaurito fino al ripristino",
  "None of your plans is being used.": "Nessuno dei tuoi piani viene usato.",
  "Your plan isn't being used.": "Il tuo piano non viene usato.",
  "No run-out time yet: the pace isn't known.": "Non si sa ancora quando si esaurisce tutto: il ritmo non è noto.",
  // pieces of the sentences below (allRuns), never alone on the page
  "The one plan in use": "L'unico piano in uso",
  "Your plans have": "I tuoi piani",
  "one after another": "uno dopo l'altro",
  "side by side": "in parallelo",
  "run out": "esauriti",
  "the first": "il primo",
  "it resets": "si ripristina",
  "they reset, the last one": "si ripristinano, l'ultimo",
  // the usage page's graph (ui/usagegraph.js)
  "No history yet: it fills in as the accounts are read.": "Ancora nessuno storico: si riempie man mano che gli account vengono letti.",
  "Plans": "Piani",
  "View as a table": "Mostra come tabella",
  "View as a graph": "Mostra come grafico",
  "Work done": "Lavoro svolto",
  "How full each plan's week is": "Quanto è piena la settimana di ogni piano",
  "Together": "Insieme",
  "No work": "Nessun lavoro",
  __patterns: [
    [/^(\S+) comes back first, (.+)\.$/, (_, n, w) => `${n} torna per primo, ${at(w)}.`],
    [/^It comes back in full ([^,]+)\.$/, (_, w) => `Torna per intero ${at(w)}.`],
    // one plan's line (planRuns)
    [/^Used up until it resets (.+)$/, (_, w) => `Esaurito fino al ripristino, ${at(w)}`],
    [/^Runs out (.+) at this pace(?:, at its (\d+)% line)?$/, (_, w, p) => `Si esaurisce ${at(w)} a questo ritmo${p ? `, alla sua linea di stop del ${p}%` : ""}`],
    [/^Won't run out: about (\d+)% left when it resets (.+)$/, (_, p, w) => `Non si esaurisce: resterà circa il ${p}% al ripristino, ${at(w)}`],
    // all the plans together (allRuns)
    [/^(Your plans|The one plan in use|Your plan) (have|has) run out(?:; (?:the first|it) resets (.+))?\.$/, (_, who, n, w) => `${WHO[who]} ${n === "have" ? "sono esauriti" : "è esaurito"}${w ? `; ${n === "have" ? "il primo " : ""}si ripristina ${at(w)}` : ""}.`],
    [/^(Used .+, your plans|The one plan in use|Your plan) (runs?) out (.+) at this pace\.$/, (_, who, n, w) => `${WHO[who]} ${n === "run" ? "si esauriscono" : "si esaurisce"} ${at(w)} a questo ritmo.`],
    [/^(Used .+, your plans|The one plan in use|Your plan) won't run out at this pace: about (\d+)% is left when (they reset, the last one|it resets) (.+)\.$/, (_, who, p, n, w) => `${WHO[who]} ${n === "it resets" ? "non si esaurisce" : "non si esauriscono"} a questo ritmo: resterà circa il ${p}% quando ${n === "it resets" ? "si ripristina," : "si ripristinano, l'ultimo"} ${at(w)}.`],
    // the page's first line (usageAnswer)
    [/^No login has room, so nothing new starts\.(?: The first to reset is (.+), in (.+)\.)?$/, (_, l, d) => `Nessun account ha margine, quindi non parte niente di nuovo.${l ? ` Il primo a ripristinarsi è ${l}, tra ${d}.` : ""}`],
    [/^(?:Only (\S+)|(\d+) of (\d+) logins) can take new runs\.(?: (.+) (are|is) at (\d+)% of the 5-hour limit\.)?$/, (_, one, n, m, hot, v, p) => `${one ? `Solo ${one} può` : `${n} account su ${m} possono`} accettare nuove esecuzioni.${hot ? ` ${hot} ${v === "are" ? "sono" : "è"} al ${p}% del limite di 5 ore.` : ""}`],
    // the list in your order, and turning an account on again
    [/^Move (.+) up$/, "Sposta $1 in su"],
    [/^Move (.+) down$/, "Sposta $1 in giù"],
    [/^(.+) is now number (\d+) of (\d+)$/, "$1 è ora il numero $2 di $3"],
    [/^The starter can use (.+) again\. New runs go to the first account in your order that has room\.$/, "L'avviatore può usare di nuovo $1. Le nuove esecuzioni vanno al primo account del tuo ordine che ha margine."],
    // where agents stop on Codex, and the person's own line (usage.js agentsLine, actions.js askProviderLine)
    [/^Agents (?:stop at ([\d.]+)%|stopped at ([\d.]+)% and start again (.+))\. What you ask runs up to ([\d.]+)%\.$/, (_, a, b, w, s) => (w ? `Gli agenti si sono fermati al ${b}% e ripartono ${at(w)}.` : `Gli agenti si fermano al ${a}%.`) + ` Quello che chiedi tu va avanti fino al ${s}%.`],
    [/^Agents stop at ([\d.]+)%\. This line is for what you ask\.$/, "Gli agenti si fermano al $1%. Questa linea vale per quello che chiedi tu."],
    // the usage page's graph: what the work came to
    [/^(\$[\d.,\s]+) at list prices$/, "$1 a prezzi di listino"],
    [/^(\$[\d.,\s]+) at list prices, last 7 days$/, "$1 a prezzi di listino, ultimi 7 giorni"],
    [/^Work done: (\$[\d.,\s]+) today, (\$[\d.,\s]+) since Monday, at API list prices\. The plans cost the same whatever this says\.$/, "Lavoro svolto: $1 oggi, $2 da lunedì, a prezzi di listino dell'API. I tuoi piani costano uguale, qualunque sia questa cifra."],
    [/^Together (\$[\d.,\s]+)$/, "Insieme $1"],
    [/^Other (\$[\d.,\s]+)$/, "Altre $1"],
  ],
};
