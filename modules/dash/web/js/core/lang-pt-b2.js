// pt: look A's sidebar words (lang-es-rail.js) and the rest Spanish had that pt lacked after lang-pt-b1; product-test ask k3709, 2026-11-30.
const SELF = {
  "Project chats": "Chats de projetos",
  "Chats": "Chats",
  "Modules": "Módulos",
  "Other conversations": "Outras conversas",
  "marked not needed": "marcado como não necessário",
  "more chat": "chat a mais",
  "more chats": "chats a mais",
  "Bring back: up the list again": "Recuperar: sobe de novo na lista",
  "Not needed: move it to the bottom of the list": "Não precisa: mover para o fim da lista",
  "Back to the first": "Voltar aos primeiros",
  "waiting for": "esperando",
  "Move some tracks or chats to a new project or another one": "Mover algumas trilhas ou chats para um projeto novo ou outro",
  "move there, and its open to-dos are copied over. A track with the same name joins the one there.": "vão para lá, e as tarefas abertas são copiadas. Uma trilha com o mesmo nome se junta à de lá.",
  "Done: puts a one-line “done” in the conversation and clears the card": "Feito: põe um “feito” de uma linha na conversa e tira o cartão",
  "Fold Projects": "Recolher Projetos",
  "Show Projects": "Mostrar Projetos",
  "Fold Project chats": "Recolher Chats de projetos",
  "Show Project chats": "Mostrar Chats de projetos",
  "Fold Chats": "Recolher Chats",
  "Show Chats": "Mostrar Chats",
  "Fold Modules": "Recolher Módulos",
  "Show Modules": "Mostrar Módulos",
  // Working's "Also running" fold and the rootwarden approval card (Spanish: lang-es-15.js, lang-es-rootok.js); product-test, 2026-11-30.
  "Also running": "Também em andamento",
  "Temporary files": "Arquivos temporários",
  "outside the board": "fora do quadro",
  "Root approved": "Root aprovou",
  // the Behind the scenes switch in a chat's menu (Spanish: lang-es-15.js); product-test, 2026-12-01.
  "Shown in full": "Mostrados por inteiro",
  "Folded into lines": "Recolhidos em linhas",
  __patterns: [
    [/^(\d+) more chats? after these$/, "$1 chats a mais depois destes"],
    [/^Bring back: (.+)$/, "Recuperar: $1"],
    [/^Not needed: (.+)$/, "Não precisa: $1"],
  ],
};
export default SELF;
