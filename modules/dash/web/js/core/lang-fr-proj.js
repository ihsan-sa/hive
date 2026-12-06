// fr: Settings › Projects, export a project and bring one in (settings.js projectsBlock, projJob); product-test rung, 2026-11-27.
// Exact English keys; the patterns are the status lines with a project or file name in them.
const W = {
  // E207: the line in a conversation's reply place while it shows the copy kept on this device (views/comms.js readOnly)
  "Offline. This is the copy kept on this device, read only; replies need a connection.": "Hors ligne. C'est la copie gardée sur cet appareil, en lecture seule ; répondre demande une connexion.",
  "Showing the chats this device last read. Trying again every few seconds.": "Affichage des discussions lues en dernier sur cet appareil. Nouvel essai toutes les quelques secondes.",
  "On, with the first line of each reply. It shows on your phone's lock screen and passes through ntfy.sh, a public service. Anyone who learns the topic below can read those lines, so keep it to yourself.": "Activé, avec la première ligne de chaque réponse. Elle s’affiche sur l’écran verrouillé du téléphone et passe par ntfy.sh, un service public. Quiconque connaît le sujet ci-dessous peut lire ces lignes, alors gardez-le pour vous.",
  "Show the reply's first line in the alert": "Afficher la première ligne de la réponse dans l’alerte",
  "Hide the reply's first line": "Masquer la première ligne de la réponse",
  "The alerts now carry the reply's first line.": "Les alertes affichent maintenant la première ligne de la réponse.",
  "The alerts no longer carry any words from a reply.": "Les alertes ne contiennent plus aucun mot d’une réponse.",
  "Off: the alert only says something is waiting, so nothing from a reply shows on the lock screen.": "Désactivé : l’alerte dit seulement que quelque chose attend, donc rien d’une réponse ne s’affiche sur l’écran verrouillé.",
  "Anyone who can see your phone's lock screen can read that line.": "Toute personne qui voit l’écran verrouillé de votre téléphone peut lire cette ligne.",
  "it stopped without saying why": "il s'est arrêté sans dire pourquoi",
  "your Hive restarted while this ran; start it again": "votre Hive a redémarré pendant l'opération ; relancez-la",
  "this sign-in can't follow it any more (full access ended after a while idle); it goes on running on your Hive, so sign in again and look in Projects": "cette connexion ne peut plus la suivre (l'accès complet a pris fin après un moment d'inactivité) ; elle continue sur votre Hive, alors reconnectez-vous et regardez dans Projets",
  "your Hive stopped answering; it may still be running, so look in Projects in a while": "votre Hive ne répond plus ; l'opération continue peut-être, alors regardez dans Projets dans un moment",
  "Move a project and its history to another Hive, as a zip.": "Déplacer un projet et son historique vers un autre Hive, en zip.",
  "Project to export": "Projet à exporter",
  "No projects yet": "Aucun projet pour l'instant",
  "Couldn't read the projects": "Impossible de lire les projets",
  "Export": "Exporter",
  "Export the project as a zip": "Exporter le projet en zip",
  "Name on this Hive (optional)": "Nom sur ce Hive (facultatif)",
  "Name for the project brought in": "Nom du projet importé",
  "Bring in a project…": "Importer un projet…",
  "Bring in a project from a zip": "Importer un projet depuis un zip",
  "What it did": "Ce qui a été fait",
  "Bring in a project": "Importer un projet",
  "Exporting": "Export de",
  "Bringing in": "Import de",
  // the store's own failure when the Hive gives no answer (store.js ask), in "X wasn't exported: …" (drive_app_lang notices, 11-27)
  "can't reach the server": "impossible de joindre le serveur",
  // the job's own refusals and lines (core/projmove.py through dash.py proj_run; design pass 12-04)
  "it isn't a zip file": "ce n'est pas un fichier zip",
  "not a project export": "ce n'est pas un export de projet",
  "no HIVE-EXPORT.json in it, so it isn't a project export from a Hive": "il ne contient pas de HIVE-EXPORT.json, ce n'est donc pas un export de projet d'un Hive",
  "it used git LFS; run git lfs install in it to get the large files back": "il utilisait git LFS ; lancez git lfs install dedans pour récupérer les gros fichiers",
  "a project is already being exported or brought in; try again when it's done": "un projet est déjà en cours d'export ou d'import ; réessayez quand ce sera fini",
};
// refusals with a name or number in them (design pass 12-04)
const E = [
  [/^a project named (.+) is already here; give it another name in the Name box$/, (_, n) => `un projet nommé ${n} existe déjà ici ; donnez-lui un autre nom dans le champ Nom`],
  [/^made by a newer Hive \(format (.+)\); update this Hive first \(hive update\)$/, (_, v) => `créé par un Hive plus récent (format ${v}) ; mettez d'abord ce Hive à jour (hive update)`],
  [/^it unpacks to (\d+) MB and only (\d+) MB is free$/, (_, a, b) => `une fois décompressé il occupe ${a} Mo et il ne reste que ${b} Mo de libre`],
];
const er = e => { if (W[e]) return W[e]; for (const [re, f] of E) if (re.test(e)) return e.replace(re, f); return e; };   // the job's own error words, when they are these
export default {
  ...W,
  "New track": "Nouvelle piste",
  "Add track": "Ajouter la piste",
  "Agents on it": "Agents dessus",
  "Working now": "Au travail en ce moment",
  "Not running now": "Pas en marche en ce moment",
  "No chats yet. Start one with +.": "Pas encore de conversation. Lancez-en une avec +.",
  "A track is one piece of the work in this project. It shows as a lane here; start its first chat with its +.": "Une piste est une partie du travail de ce projet. Elle s'affiche ici comme une voie ; lancez sa première conversation avec son +.",
  __patterns: [
    // D25: a track as a lane in the project (tracks.js newTrackDialog, the Agents on it line)
    [/^New track in (.+)$/, (_, n) => `Nouvelle piste dans ${n}`],
    [/^Add a track to (.+): a lane for one piece of work, with no chat until one starts in it$/, (_, n) => `Ajouter une piste à ${n} : une voie pour une partie du travail, sans conversation tant qu'aucune n'y commence`],
    [/^a track called (.+) is already in this project; pick another name$/, (_, n) => `une piste appelée ${n} existe déjà dans ce projet ; choisissez un autre nom`],
    [/^(\d+) agents? on it, (\d+) working now$/, (_, a, b) => `${a === "1" ? "1 agent dessus" : a + " agents dessus"}, ${b} au travail en ce moment`],
    [/^(\d+) agents? on it$/, (_, a) => `${a === "1" ? "1 agent dessus" : a + " agents dessus"}`],
    [/^Exporting (.+?)(…?)$/, (_, n, d) => `Export de ${n}` + d],
    [/^Bringing in (.+?)(…?)$/, (_, n, d) => `Import de ${n}` + d],
    [/^(.+) is downloading\. Bring it in on the other Hive with "Bring in a project", here in its Settings\.$/, (_, f) => `${f} est en cours de téléchargement. Importez-le sur l'autre Hive avec « Importer un projet », dans ses Réglages.`],
    [/^(.+) wasn't exported: (.+)$/, (_, n, x) => { const e = er(x); return `${n} n'a pas été exporté : ${e}`; }],
    [/^Brought in as (.+): it's in Projects now\.$/, (_, n) => `Importé sous le nom ${n} : il est maintenant dans Projets.`],
    [/^(.+) wasn't brought in: (.+)$/, (_, n, x) => { const e = er(x); return `${n} n'a pas été importé : ${e}`; }],
    // the lines under What it did: core/projmove.py's own output (design pass 12-04)
    [/^exported (.+?): (\d+) files( and its git history)?$/, (_, n, c, g) => `${n} exporté : ${c} fichiers${g ? " et son historique git" : ""}`],
    [/^brought in (.+?): (\d+) files(?:, git at ([0-9a-f]+))?$/, (_, n, c, h) => `${n} importé : ${c} fichiers${h ? ", git à " + h : ""}`],
    [/^left out: (\d+) links, (\d+) other special files \(a zip holds plain files only\)$/, (_, a, b) => `laissés de côté : ${a} liens, ${b} autres fichiers spéciaux (un zip ne contient que des fichiers ordinaires)`],
    [/^left out, as commands from elsewhere: (\d+) git hooks, (\d+) \.git\/config settings \(remotes and branches kept\)$/, (_, a, b) => `laissés de côté, car ce sont des commandes venues d'ailleurs : ${a} hooks git, ${b} réglages de .git/config (dépôts distants et branches conservés)`],
    [/^left out: (\d+) submodules; run git submodule update --init in it to fetch them again$/, (_, a) => `laissés de côté : ${a} sous-modules ; lancez git submodule update --init dedans pour les récupérer`],
    [/^note: the export was made at ([0-9a-f]+)$/, (_, h) => `note : l'export a été fait à ${h}`],
  ],
};
