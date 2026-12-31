// pt: a conversation's folds (comms.js foldWords, foldRow); design pass 2026-12-04 #13 (ui-redesign R-1203-o).
// "3 messages between Agent A and Agent B", "Hide 1 update from Agent C": the names as the message heads say them (Agent X), the rest kept.
const W = {
  "to": "para",
  "Fold them back into one line": "Recolher numa linha de novo",
  "Show them here": "Mostrar aqui",
  // Start, step 1: the plan line (js/views/start.js noPlanLine; nightly 2026-12-04).
  "No plan yet? Agents need a paid one:": "Ainda sem plano? Os agentes precisam de um pago:",
  "No plan yet? Your Hive needs a paid one:": "Ainda sem plano? Seu Hive precisa de um pago:",
  "Claude Pro or Max": "Claude Pro ou Max",
  ". Sign in once you have it.": ". Entre quando tiver.",
  "ChatGPT Plus or Pro": "ChatGPT Plus ou Pro",
  ", or an API key with credit from": ", ou uma chave de API com crédito da",
  "or": "ou",
  ". Any one of them is enough.": ". Qualquer um basta.",
  "Anthropic": "Anthropic",
  "OpenRouter": "OpenRouter",
  // Share this result: the share-link notices (js/ui/share.js; nightly 2026-12-05).
  "Email it": "Enviar por e-mail",
  "Not done": "Não feito",
  "Add at least one email": "Adicione pelo menos um e-mail",
  "Link made and copied.": "Link criado e copiado.",
  "Link made.": "Link criado.",
  "Anyone who has it can read the page.": "Quem tiver o link pode ler a página.",
  "Send it with Email it; only those emails can open it.": "Envie-o com Enviar por e-mail; só esses e-mails podem abri-lo.",
  "It shows the conversation as it is now; Turn off ends it.": "Mostra a conversa como está agora; Desativar encerra-o.",
};
const nm = w => w.replace(/\bAgent ([A-Z]{1,2})\b/g, "Agente $1").replace(/ and /g, " e ");
const N = (n, k) => k === "u" ? (n === 1 ? "1 atualização" : `${n} atualizações`) : (n === 1 ? "1 mensagem" : `${n} mensagens`);
const say = (n, k, x, w) => N(n, k) + (x === "between agents" ? " entre agentes" : x === "behind the scenes" ? " nos bastidores" : w ? (x === "between" ? " entre " : " de ") + nm(w) : "");
const fold = (h, n, k, x, w) => (h ? "Ocultar " : "") + say(n, k, x, w);
export default {
  ...W,
  "All projects": "Todos os projetos",
  "Today and yesterday": "Hoje e ontem",
  "What moved today and yesterday, by project. Click a project's name for the whole picture.": "O que mudou hoje e ontem, por projeto. Clique no nome de um projeto para ver tudo.",
  __patterns: [
    [/^(\d+) more tracks$/, "Mais $1 trilhas"],   // a project's fold of tracks at phone width (tracks.js trackBlocks, design pass 1220 #6); n is always 2 or more
    [/^(\d+) more projects$/, "Mais $1 projetos"],   // the home's days past the first few projects (ui/homedays.js); 2 or more
    [/^(\d+) more chats$/, "Mais $1 chats"],   // a project's other chats that day (ui/homedays.js); 2 or more
    [/^1 more chat$/, "Mais 1 chat"], [/^(\d+) chats had new messages$/, "$1 chats tiveram mensagens novas"], [/^had new messages\.$/, "teve mensagens novas."], [/^Machine notices$/, "Avisos do sistema"],
    // the title's orange dot (comms.js titleBtn, design pass #15): its count, on hover and to a screen reader
    [/^(\d+) hidden: open for the way to show them$/, (_, n) => `${n} mensagens ocultas: abra para ver como mostrá-las`],
    [/^(Hide )?(\d+) (?:(message|update)s?)(?: (between agents|behind the scenes)| (between|from) (.+))?$/, (_, h, n, k, a, b, w) => fold(!!h, +n, k === "update" ? "u" : "m", a || b, w)],
  ],
};
