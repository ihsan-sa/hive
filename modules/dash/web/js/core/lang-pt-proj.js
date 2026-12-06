// pt: Settings › Projects, export a project and bring one in (settings.js projectsBlock, projJob); product-test rung, 2026-11-27.
// Exact English keys; the patterns are the status lines with a project or file name in them.
const W = {
  // E207: the line in a conversation's reply place while it shows the copy kept on this device (views/comms.js readOnly)
  "Offline. This is the copy kept on this device, read only; replies need a connection.": "Sem conexão. Esta é a cópia guardada neste dispositivo, só leitura; para responder é preciso conexão.",
  "Showing the chats this device last read. Trying again every few seconds.": "Mostrando as conversas lidas por último neste dispositivo. Tentando de novo a cada poucos segundos.",
  "On, with the first line of each reply. It shows on your phone's lock screen and passes through ntfy.sh, a public service. Anyone who learns the topic below can read those lines, so keep it to yourself.": "Ativado, com a primeira linha de cada resposta. Ela aparece na tela de bloqueio do celular e passa pelo ntfy.sh, um serviço público. Quem souber o tópico abaixo pode ler essas linhas, então guarde-o para você.",
  "Show the reply's first line in the alert": "Mostrar a primeira linha da resposta no alerta",
  "Hide the reply's first line": "Ocultar a primeira linha da resposta",
  "The alerts now carry the reply's first line.": "Os alertas agora trazem a primeira linha da resposta.",
  "The alerts no longer carry any words from a reply.": "Os alertas não trazem mais nenhuma palavra de uma resposta.",
  "Off: the alert only says something is waiting, so nothing from a reply shows on the lock screen.": "Desativado: o alerta só diz que algo está esperando, então nada de uma resposta aparece na tela de bloqueio.",
  "Anyone who can see your phone's lock screen can read that line.": "Qualquer pessoa que veja a tela de bloqueio do seu celular pode ler essa linha.",
  "it stopped without saying why": "parou sem dizer porquê",
  "your Hive restarted while this ran; start it again": "seu Hive reiniciou enquanto isto rodava; comece de novo",
  "this sign-in can't follow it any more (full access ended after a while idle); it goes on running on your Hive, so sign in again and look in Projects": "esta sessão não consegue mais acompanhar (o acesso completo terminou após um tempo sem atividade); continua rodando no seu Hive, então entre de novo e veja em Projetos",
  "your Hive stopped answering; it may still be running, so look in Projects in a while": "seu Hive parou de responder; talvez ainda esteja rodando, então veja em Projetos daqui a pouco",
  "Move a project and its history to another Hive, as a zip.": "Mova um projeto e o seu histórico para outro Hive, como zip.",
  "Project to export": "Projeto a exportar",
  "No projects yet": "Ainda não há projetos",
  "Couldn't read the projects": "Não foi possível ler os projetos",
  "Export": "Exportar",
  "Export the project as a zip": "Exportar o projeto como zip",
  "Name on this Hive (optional)": "Nome neste Hive (opcional)",
  "Name for the project brought in": "Nome do projeto trazido",
  "Bring in a project…": "Trazer um projeto…",
  "Bring in a project from a zip": "Trazer um projeto de um zip",
  "What it did": "O que ele fez",
  "Bring in a project": "Trazer um projeto",
  "Exporting": "Exportando",
  "Bringing in": "Trazendo",
  // the store's own failure when the Hive gives no answer (store.js ask), in "X wasn't exported: …" (drive_app_lang notices, 11-27)
  "can't reach the server": "não foi possível acessar o servidor",
  // the job's own refusals and lines (core/projmove.py through dash.py proj_run; design pass 12-04)
  "it isn't a zip file": "não é um arquivo zip",
  "not a project export": "não é uma exportação de projeto",
  "no HIVE-EXPORT.json in it, so it isn't a project export from a Hive": "não tem HIVE-EXPORT.json, então não é uma exportação de projeto de um Hive",
  "it used git LFS; run git lfs install in it to get the large files back": "usava git LFS; rode git lfs install nele para recuperar os arquivos grandes",
  "a project is already being exported or brought in; try again when it's done": "um projeto já está sendo exportado ou trazido; tente de novo quando terminar",
};
// refusals with a name or number in them (design pass 12-04)
const E = [
  [/^a project named (.+) is already here; give it another name in the Name box$/, (_, n) => `já existe um projeto chamado ${n} aqui; dê outro nome a ele no campo Nome`],
  [/^made by a newer Hive \(format (.+)\); update this Hive first \(hive update\)$/, (_, v) => `feito por um Hive mais novo (formato ${v}); atualize este Hive primeiro (hive update)`],
  [/^it unpacks to (\d+) MB and only (\d+) MB is free$/, (_, a, b) => `descompactado ocupa ${a} MB e só há ${b} MB livres`],
];
const er = e => { if (W[e]) return W[e]; for (const [re, f] of E) if (re.test(e)) return e.replace(re, f); return e; };   // the job's own error words, when they are these
export default {
  ...W,
  "New track": "Nova trilha",
  "Add track": "Adicionar trilha",
  "Agents on it": "Agentes nela",
  "Working now": "Trabalhando agora",
  "Not running now": "Parado agora",
  "No chats yet. Start one with +.": "Ainda não há conversas. Comece uma com +.",
  "A track is one piece of the work in this project. It shows as a lane here; start its first chat with its +.": "Uma trilha é uma parte do trabalho deste projeto. Ela aparece aqui como uma faixa; comece a primeira conversa dela com o seu +.",
  __patterns: [
    // D25: a track as a lane in the project (tracks.js newTrackDialog, the Agents on it line)
    [/^New track in (.+)$/, (_, n) => `Nova trilha em ${n}`],
    [/^Add a track to (.+): a lane for one piece of work, with no chat until one starts in it$/, (_, n) => `Adicionar uma trilha a ${n}: uma faixa para uma parte do trabalho, sem conversa até que uma comece nela`],
    [/^a track called (.+) is already in this project; pick another name$/, (_, n) => `já existe uma trilha chamada ${n} neste projeto; escolha outro nome`],
    [/^(\d+) agents? on it, (\d+) working now$/, (_, a, b) => `${a === "1" ? "1 agente nela" : a + " agentes nela"}, ${b} trabalhando agora`],
    [/^(\d+) agents? on it$/, (_, a) => `${a === "1" ? "1 agente nela" : a + " agentes nela"}`],
    [/^Exporting (.+?)(…?)$/, (_, n, d) => `Exportando ${n}` + d],
    [/^Bringing in (.+?)(…?)$/, (_, n, d) => `Trazendo ${n}` + d],
    [/^(.+) is downloading\. Bring it in on the other Hive with "Bring in a project", here in its Settings\.$/, (_, f) => `${f} está baixando. Traga-o no outro Hive com “Trazer um projeto”, nas Configurações dele.`],
    [/^(.+) wasn't exported: (.+)$/, (_, n, x) => { const e = er(x); return `${n} não foi exportado: ${e}`; }],
    [/^Brought in as (.+): it's in Projects now\.$/, (_, n) => `Trazido como ${n}: já está em Projetos.`],
    [/^(.+) wasn't brought in: (.+)$/, (_, n, x) => { const e = er(x); return `${n} não foi trazido: ${e}`; }],
    // the lines under What it did: core/projmove.py's own output (design pass 12-04)
    [/^exported (.+?): (\d+) files( and its git history)?$/, (_, n, c, g) => `${n} exportado: ${c} arquivos${g ? " e seu histórico do git" : ""}`],
    [/^brought in (.+?): (\d+) files(?:, git at ([0-9a-f]+))?$/, (_, n, c, h) => `${n} trazido: ${c} arquivos${h ? ", git em " + h : ""}`],
    [/^left out: (\d+) links, (\d+) other special files \(a zip holds plain files only\)$/, (_, a, b) => `deixados de fora: ${a} links, ${b} outros arquivos especiais (um zip guarda só arquivos comuns)`],
    [/^left out, as commands from elsewhere: (\d+) git hooks, (\d+) \.git\/config settings \(remotes and branches kept\)$/, (_, a, b) => `deixados de fora, por serem comandos de outro lugar: ${a} hooks do git, ${b} configurações do .git/config (remotos e branches mantidos)`],
    [/^left out: (\d+) submodules; run git submodule update --init in it to fetch them again$/, (_, a) => `deixados de fora: ${a} submódulos; rode git submodule update --init nele para buscá-los de novo`],
    [/^note: the export was made at ([0-9a-f]+)$/, (_, h) => `nota: a exportação foi feita em ${h}`],
  ],
};
