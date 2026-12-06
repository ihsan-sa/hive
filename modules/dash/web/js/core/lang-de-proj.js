// de: Settings › Projects, export a project and bring one in (settings.js projectsBlock, projJob); product-test rung, 2026-11-27.
// Exact English keys; the patterns are the status lines with a project or file name in them.
const W = {
  // E207: the line in a conversation's reply place while it shows the copy kept on this device (views/comms.js readOnly)
  "Offline. This is the copy kept on this device, read only; replies need a connection.": "Offline. Das ist die auf diesem Gerät gespeicherte Kopie, nur zum Lesen; Antworten brauchen eine Verbindung.",
  "Showing the chats this device last read. Trying again every few seconds.": "Zeige die Chats, die dieses Gerät zuletzt gelesen hat. Neuer Versuch alle paar Sekunden.",
  "On, with the first line of each reply. It shows on your phone's lock screen and passes through ntfy.sh, a public service. Anyone who learns the topic below can read those lines, so keep it to yourself.": "Ein, mit der ersten Zeile jeder Antwort. Sie erscheint auf dem Sperrbildschirm deines Handys und läuft über ntfy.sh, einen öffentlichen Dienst. Wer das Thema unten kennt, kann diese Zeilen lesen, also behalte es für dich.",
  "Show the reply's first line in the alert": "Erste Zeile der Antwort in der Benachrichtigung zeigen",
  "Hide the reply's first line": "Erste Zeile der Antwort ausblenden",
  "The alerts now carry the reply's first line.": "Die Benachrichtigungen zeigen jetzt die erste Zeile der Antwort.",
  "The alerts no longer carry any words from a reply.": "Die Benachrichtigungen enthalten keine Wörter aus einer Antwort mehr.",
  "Off: the alert only says something is waiting, so nothing from a reply shows on the lock screen.": "Aus: Die Benachrichtigung sagt nur, dass etwas wartet, also erscheint nichts aus einer Antwort auf dem Sperrbildschirm.",
  "Anyone who can see your phone's lock screen can read that line.": "Wer den Sperrbildschirm deines Handys sieht, kann diese Zeile lesen.",
  "it stopped without saying why": "es hat ohne Angabe von Gründen aufgehört",
  "your Hive restarted while this ran; start it again": "dein Hive wurde währenddessen neu gestartet; starte es noch einmal",
  "this sign-in can't follow it any more (full access ended after a while idle); it goes on running on your Hive, so sign in again and look in Projects": "diese Anmeldung kann es nicht mehr verfolgen (der volle Zugriff endete nach einer Weile ohne Aktivität); es läuft auf deinem Hive weiter, also melde dich erneut an und sieh unter Projekte nach",
  "your Hive stopped answering; it may still be running, so look in Projects in a while": "dein Hive antwortet nicht mehr; es läuft vielleicht noch, also sieh in einer Weile unter Projekte nach",
  "Move a project and its history to another Hive, as a zip.": "Ein Projekt samt Verlauf als Zip in ein anderes Hive bringen.",
  "Project to export": "Zu exportierendes Projekt",
  "No projects yet": "Noch keine Projekte",
  "Couldn't read the projects": "Die Projekte konnten nicht gelesen werden",
  "Export": "Exportieren",
  "Export the project as a zip": "Das Projekt als ZIP exportieren",
  "Name on this Hive (optional)": "Name in diesem Hive (optional)",
  "Name for the project brought in": "Name für das übernommene Projekt",
  "Bring in a project…": "Projekt übernehmen…",
  "Bring in a project from a zip": "Ein Projekt aus einer ZIP übernehmen",
  "What it did": "Was es getan hat",
  "Bring in a project": "Projekt übernehmen",
  "Exporting": "Exportiere",
  "Bringing in": "Übernehme",
  // the store's own failure when the Hive gives no answer (store.js ask), in "X wasn't exported: …" (drive_app_lang notices, 11-27)
  "can't reach the server": "Server nicht erreichbar",
  // the job's own refusals and lines (core/projmove.py through dash.py proj_run; design pass 12-04)
  "it isn't a zip file": "das ist keine ZIP-Datei",
  "not a project export": "das ist kein Projektexport",
  "no HIVE-EXPORT.json in it, so it isn't a project export from a Hive": "es enthält keine HIVE-EXPORT.json, ist also kein Projektexport aus einem Hive",
  "it used git LFS; run git lfs install in it to get the large files back": "es nutzte git LFS; führe darin git lfs install aus, um die großen Dateien zurückzuholen",
  "a project is already being exported or brought in; try again when it's done": "es wird schon ein Projekt exportiert oder übernommen; versuche es wieder, wenn das fertig ist",
};
// refusals with a name or number in them (design pass 12-04)
const E = [
  [/^a project named (.+) is already here; give it another name in the Name box$/, (_, n) => `hier gibt es schon ein Projekt namens ${n}; gib ihm im Feld Name einen anderen Namen`],
  [/^made by a newer Hive \(format (.+)\); update this Hive first \(hive update\)$/, (_, v) => `von einem neueren Hive erstellt (Format ${v}); aktualisiere zuerst diesen Hive (hive update)`],
  [/^it unpacks to (\d+) MB and only (\d+) MB is free$/, (_, a, b) => `entpackt braucht es ${a} MB, und nur ${b} MB sind frei`],
];
const er = e => { if (W[e]) return W[e]; for (const [re, f] of E) if (re.test(e)) return e.replace(re, f); return e; };   // the job's own error words, when they are these
export default {
  ...W,
  "New track": "Neue Spur",
  "Add track": "Spur hinzufügen",
  "Agents on it": "Agenten daran",
  "Working now": "Arbeitet gerade",
  "Not running now": "Läuft gerade nicht",
  "No chats yet. Start one with +.": "Noch keine Chats. Starte einen mit +.",
  "A track is one piece of the work in this project. It shows as a lane here; start its first chat with its +.": "Eine Spur ist ein Teil der Arbeit in diesem Projekt. Sie erscheint hier als Bahn; starte ihren ersten Chat mit ihrem +.",
  __patterns: [
    // D25: a track as a lane in the project (tracks.js newTrackDialog, the Agents on it line)
    [/^New track in (.+)$/, (_, n) => `Neue Spur in ${n}`],
    [/^Add a track to (.+): a lane for one piece of work, with no chat until one starts in it$/, (_, n) => `Eine Spur zu ${n} hinzufügen: eine Bahn für einen Teil der Arbeit, ohne Chat, bis einer darin beginnt`],
    [/^a track called (.+) is already in this project; pick another name$/, (_, n) => `in diesem Projekt gibt es schon eine Spur namens ${n}; wähle einen anderen Namen`],
    [/^(\d+) agents? on it, (\d+) working now$/, (_, a, b) => `${a === "1" ? "1 Agent daran" : a + " Agenten daran"}, ${b === "1" ? "1 arbeitet gerade" : b + " arbeiten gerade"}`],
    [/^(\d+) agents? on it$/, (_, a) => `${a === "1" ? "1 Agent daran" : a + " Agenten daran"}`],
    [/^Exporting (.+?)(…?)$/, (_, n, d) => `Exportiere ${n}` + d],
    [/^Bringing in (.+?)(…?)$/, (_, n, d) => `Übernehme ${n}` + d],
    [/^(.+) is downloading\. Bring it in on the other Hive with "Bring in a project", here in its Settings\.$/, (_, f) => `${f} wird heruntergeladen. Übernimm es auf dem anderen Hive mit „Projekt übernehmen“ in dessen Einstellungen.`],
    [/^(.+) wasn't exported: (.+)$/, (_, n, x) => { const e = er(x); return `${n} wurde nicht exportiert: ${e}`; }],
    [/^Brought in as (.+): it's in Projects now\.$/, (_, n) => `Übernommen als ${n}: es ist jetzt unter Projekte.`],
    [/^(.+) wasn't brought in: (.+)$/, (_, n, x) => { const e = er(x); return `${n} wurde nicht übernommen: ${e}`; }],
    // the lines under What it did: core/projmove.py's own output (design pass 12-04)
    [/^exported (.+?): (\d+) files( and its git history)?$/, (_, n, c, g) => `${n} exportiert: ${c} Dateien${g ? " und sein Git-Verlauf" : ""}`],
    [/^brought in (.+?): (\d+) files(?:, git at ([0-9a-f]+))?$/, (_, n, c, h) => `${n} übernommen: ${c} Dateien${h ? ", Git bei " + h : ""}`],
    [/^left out: (\d+) links, (\d+) other special files \(a zip holds plain files only\)$/, (_, a, b) => `weggelassen: ${a} Links, ${b} weitere Spezialdateien (ein ZIP enthält nur normale Dateien)`],
    [/^left out, as commands from elsewhere: (\d+) git hooks, (\d+) \.git\/config settings \(remotes and branches kept\)$/, (_, a, b) => `weggelassen, weil es Befehle von anderswo sind: ${a} Git-Hooks, ${b} Einstellungen aus .git/config (Remotes und Branches bleiben)`],
    [/^left out: (\d+) submodules; run git submodule update --init in it to fetch them again$/, (_, a) => `weggelassen: ${a} Submodule; führe darin git submodule update --init aus, um sie wieder zu holen`],
    [/^note: the export was made at ([0-9a-f]+)$/, (_, h) => `Hinweis: der Export wurde bei ${h} gemacht`],
  ],
};
