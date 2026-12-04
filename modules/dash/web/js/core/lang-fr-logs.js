// fr: Settings › Package logs, a zip of what the agents did (settings.js logsBlock, projJob, dash.py logs_done); ui-redesign R-1114-m, 2026-12-03.
// Exact English keys; the patterns are the status lines with a time, a file name, an error or a count in them.
const W = {
  "Package logs": "Empaqueter les journaux",
  "What the agents did over the time you pick, in one zip: their transcripts, the board and the Hive's events. Secrets are masked, then checked again before it's offered.": "Ce que les agents ont fait sur la période choisie, dans un zip : leurs transcriptions, le tableau et les événements du Hive. Les secrets sont masqués, puis vérifiés à nouveau avant que le zip soit proposé.",
  "How far back": "Depuis quand",
  "Last hour": "Dernière heure",
  "Last 6 hours": "6 dernières heures",
  "Last day": "Dernier jour",
  "Last 3 days": "3 derniers jours",
  "Last week": "Dernière semaine",
  "Package": "Empaqueter",
  "Package the logs as a zip": "Empaqueter les journaux en zip",
  "Packing the logs… A day takes a few minutes.": "Empaquetage des journaux… Une journée prend quelques minutes.",
  "Packing the logs": "Empaquetage des journaux",
  "What the pack holds": "Contenu du paquet",
  "this sign-in can't follow it any more (full access ended after a while idle); sign in again and package the logs again": "cette connexion ne peut plus la suivre (l'accès complet a pris fin après un moment d'inactivité) ; reconnectez-vous et empaquetez à nouveau les journaux",
  "your Hive stopped answering; try again in a while": "votre Hive ne répond plus ; réessayez dans un moment",
  "logs are already being packed; try again when it's done": "des journaux sont déjà en cours d'empaquetage ; réessayez quand ce sera fini",
  "this Hive can't pack logs: the hivelog module isn't installed": "ce Hive ne peut pas empaqueter les journaux : le module hivelog n'est pas installé",
  "its last check still found something that looks like a secret, so no zip is offered; ask an agent to look at hivelog's pack": "sa dernière vérification a encore trouvé quelque chose qui ressemble à un secret, donc aucun zip n'est proposé ; demandez à un agent d'examiner l'empaquetage de hivelog",
  "the pack didn't make its zip": "l'empaquetage n'a pas produit son zip",
};
const er = e => W[e] || e;   // the job's own error words, when they are these
export default {
  ...W,
  __patterns: [
    [/^Packing the logs… (\d+:\d\d) so far\.$/, (_, t) => `Empaquetage des journaux… ${t} écoulées.`],
    [/^(.+) is downloading\. Some logs couldn't be packed; they're listed below\.$/, (_, f) => `${f} est en cours de téléchargement. Certains journaux n'ont pas pu être empaquetés ; ils sont listés ci-dessous.`],
    [/^(.+\.zip) is downloading\.$/, (_, f) => `${f} est en cours de téléchargement.`],
    [/^The logs weren't packed: (.+)$/, (_, x) => { const e = er(x); return `Les journaux n'ont pas été empaquetés : ${e}`; }],
    [/^Packing the logs: (.+)$/, (_, x) => { const e = er(x); return `Empaquetage des journaux : ${e}`; }],
    [/^Packed (\d+) sessions, (\d+) files, (\d+) secrets masked\.$/, (_, s, f, m) => `${s} sessions, ${f} fichiers empaquetés, ${m} secrets masqués.`],
    [/^Missing: (.+)$/, (_, x) => "Manquant : " + x],
    [/^Note: (.+)$/, (_, x) => "Remarque : " + x],
    [/^and (\d+) more, listed in the zip's manifest$/, (_, n) => `et ${n} de plus, listés dans le manifeste du zip`],
  ],
};
