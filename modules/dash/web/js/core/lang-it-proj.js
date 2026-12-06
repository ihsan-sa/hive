// it: Settings › Projects, export a project and bring one in (settings.js projectsBlock, projJob); product-test rung, 2026-11-27.
// Exact English keys; the patterns are the status lines with a project or file name in them.
const W = {
  // E207: the line in a conversation's reply place while it shows the copy kept on this device (views/comms.js readOnly)
  "Offline. This is the copy kept on this device, read only; replies need a connection.": "Offline. È la copia salvata su questo dispositivo, solo lettura; per rispondere serve una connessione.",
  "Showing the chats this device last read. Trying again every few seconds.": "Mostro le chat lette per ultime su questo dispositivo. Riprovo ogni pochi secondi.",
  "On, with the first line of each reply. It shows on your phone's lock screen and passes through ntfy.sh, a public service. Anyone who learns the topic below can read those lines, so keep it to yourself.": "Attivo, con la prima riga di ogni risposta. Compare sulla schermata di blocco del telefono e passa da ntfy.sh, un servizio pubblico. Chi conosce l’argomento qui sotto può leggere quelle righe, quindi tienilo per te.",
  "Show the reply's first line in the alert": "Mostra la prima riga della risposta nell’avviso",
  "Hide the reply's first line": "Nascondi la prima riga della risposta",
  "The alerts now carry the reply's first line.": "Gli avvisi ora mostrano la prima riga della risposta.",
  "The alerts no longer carry any words from a reply.": "Gli avvisi non contengono più parole di una risposta.",
  "Off: the alert only says something is waiting, so nothing from a reply shows on the lock screen.": "Spento: l’avviso dice solo che qualcosa ti aspetta, quindi niente di una risposta compare sulla schermata di blocco.",
  "Anyone who can see your phone's lock screen can read that line.": "Chiunque veda la schermata di blocco del tuo telefono può leggere quella riga.",
  "it stopped without saying why": "si è fermato senza dire perché",
  "your Hive restarted while this ran; start it again": "il tuo Hive si è riavviato durante l'operazione; riavviala",
  "this sign-in can't follow it any more (full access ended after a while idle); it goes on running on your Hive, so sign in again and look in Projects": "questo accesso non può più seguirla (l'accesso completo è scaduto dopo un po' di inattività); continua sul tuo Hive, quindi accedi di nuovo e guarda in Progetti",
  "your Hive stopped answering; it may still be running, so look in Projects in a while": "il tuo Hive ha smesso di rispondere; forse è ancora in corso, quindi guarda in Progetti tra un po'",
  "Move a project and its history to another Hive, as a zip.": "Sposta un progetto e la sua cronologia in un altro Hive, come zip.",
  "Project to export": "Progetto da esportare",
  "No projects yet": "Ancora nessun progetto",
  "Couldn't read the projects": "Impossibile leggere i progetti",
  "Export": "Esporta",
  "Export the project as a zip": "Esporta il progetto come zip",
  "Name on this Hive (optional)": "Nome su questo Hive (facoltativo)",
  "Name for the project brought in": "Nome del progetto importato",
  "Bring in a project…": "Importa un progetto…",
  "Bring in a project from a zip": "Importa un progetto da uno zip",
  "What it did": "Cosa ha fatto",
  "Bring in a project": "Importa un progetto",
  "Exporting": "Esportazione di",
  "Bringing in": "Importazione di",
  // the store's own failure when the Hive gives no answer (store.js ask), in "X wasn't exported: …" (drive_app_lang notices, 11-27)
  "can't reach the server": "impossibile raggiungere il server",
  // the job's own refusals and lines (core/projmove.py through dash.py proj_run; design pass 12-04)
  "it isn't a zip file": "non è un file zip",
  "not a project export": "non è un'esportazione di progetto",
  "no HIVE-EXPORT.json in it, so it isn't a project export from a Hive": "non contiene HIVE-EXPORT.json, quindi non è un'esportazione di progetto da un Hive",
  "it used git LFS; run git lfs install in it to get the large files back": "usava git LFS; esegui git lfs install al suo interno per recuperare i file grandi",
  "a project is already being exported or brought in; try again when it's done": "un progetto è già in esportazione o importazione; riprova quando ha finito",
};
// refusals with a name or number in them (design pass 12-04)
const E = [
  [/^a project named (.+) is already here; give it another name in the Name box$/, (_, n) => `qui c'è già un progetto chiamato ${n}; dagli un altro nome nel campo Nome`],
  [/^made by a newer Hive \(format (.+)\); update this Hive first \(hive update\)$/, (_, v) => `creato da un Hive più recente (formato ${v}); aggiorna prima questo Hive (hive update)`],
  [/^it unpacks to (\d+) MB and only (\d+) MB is free$/, (_, a, b) => `una volta estratto occupa ${a} MB e ne restano liberi solo ${b} MB`],
];
const er = e => { if (W[e]) return W[e]; for (const [re, f] of E) if (re.test(e)) return e.replace(re, f); return e; };   // the job's own error words, when they are these
export default {
  ...W,
  "New track": "Nuova traccia",
  "Add track": "Aggiungi traccia",
  "Agents on it": "Agenti al lavoro",
  "Working now": "Al lavoro ora",
  "Not running now": "Non in esecuzione ora",
  "No chats yet. Start one with +.": "Ancora nessuna chat. Iniziane una con +.",
  "A track is one piece of the work in this project. It shows as a lane here; start its first chat with its +.": "Una traccia è una parte del lavoro di questo progetto. Qui appare come una corsia; inizia la sua prima chat con il suo +.",
  __patterns: [
    // D25: a track as a lane in the project (tracks.js newTrackDialog, the Agents on it line)
    [/^New track in (.+)$/, (_, n) => `Nuova traccia in ${n}`],
    [/^Add a track to (.+): a lane for one piece of work, with no chat until one starts in it$/, (_, n) => `Aggiungi una traccia a ${n}: una corsia per una parte del lavoro, senza chat finché non ne inizia una`],
    [/^a track called (.+) is already in this project; pick another name$/, (_, n) => `in questo progetto c'è già una traccia chiamata ${n}; scegli un altro nome`],
    [/^(\d+) agents? on it, (\d+) working now$/, (_, a, b) => `${a === "1" ? "1 agente al lavoro" : a + " agenti al lavoro"}, ${b === "1" ? "1 attivo ora" : b + " attivi ora"}`],
    [/^(\d+) agents? on it$/, (_, a) => `${a === "1" ? "1 agente al lavoro" : a + " agenti al lavoro"}`],
    [/^Exporting (.+?)(…?)$/, (_, n, d) => `Esportazione di ${n}` + d],
    [/^Bringing in (.+?)(…?)$/, (_, n, d) => `Importazione di ${n}` + d],
    [/^(.+) is downloading\. Bring it in on the other Hive with "Bring in a project", here in its Settings\.$/, (_, f) => `${f} è in download. Importalo sull'altro Hive con «Importa un progetto», nelle sue Impostazioni.`],
    [/^(.+) wasn't exported: (.+)$/, (_, n, x) => { const e = er(x); return `${n} non è stato esportato: ${e}`; }],
    [/^Brought in as (.+): it's in Projects now\.$/, (_, n) => `Importato come ${n}: ora è in Progetti.`],
    [/^(.+) wasn't brought in: (.+)$/, (_, n, x) => { const e = er(x); return `${n} non è stato importato: ${e}`; }],
    // the lines under What it did: core/projmove.py's own output (design pass 12-04)
    [/^exported (.+?): (\d+) files( and its git history)?$/, (_, n, c, g) => `${n} esportato: ${c} file${g ? " e la sua cronologia git" : ""}`],
    [/^brought in (.+?): (\d+) files(?:, git at ([0-9a-f]+))?$/, (_, n, c, h) => `${n} importato: ${c} file${h ? ", git a " + h : ""}`],
    [/^left out: (\d+) links, (\d+) other special files \(a zip holds plain files only\)$/, (_, a, b) => `lasciati fuori: ${a} link, ${b} altri file speciali (uno zip contiene solo file normali)`],
    [/^left out, as commands from elsewhere: (\d+) git hooks, (\d+) \.git\/config settings \(remotes and branches kept\)$/, (_, a, b) => `lasciati fuori, perché comandi venuti da altrove: ${a} hook git, ${b} impostazioni di .git/config (remoti e rami mantenuti)`],
    [/^left out: (\d+) submodules; run git submodule update --init in it to fetch them again$/, (_, a) => `lasciati fuori: ${a} sottomoduli; esegui git submodule update --init al suo interno per riaverli`],
    [/^note: the export was made at ([0-9a-f]+)$/, (_, h) => `nota: l'esportazione è stata fatta a ${h}`],
  ],
};
