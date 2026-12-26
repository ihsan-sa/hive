// es: Approve, Deny, Done and Comment on a Needs you row (ui/quick.js decideBar, the person 112915202c52), and a conversation's jobs listed
// in This chat (preview/chatside.js, the person 1223110433d2). Exact English keys, then the built lines.
const SELF = {
  "This chat, the panel this button opens, lists your side chats.": "Esta conversación, el panel que abre este botón, muestra tus chats aparte.",
  "Its side conversations, under its row in the list of chats": "Sus conversaciones secundarias, bajo su fila en la lista de conversaciones",
  "The line under a conversation's title says where it stands: working, waiting, done, or needing you. This chat, the panel beside it, has the whole summary.": "La línea bajo el título de una conversación dice cómo va: en marcha, en espera, terminada o esperándote. Esta conversación, el panel de al lado, tiene el resumen completo.",
  "Approve: sends “Approved.” to the conversation": "Aprobar: envía “Aprobado.” a la conversación",
  "Deny: sends “Denied.” to the conversation": "Rechazar: envía “Rechazado.” a la conversación",
  "Comment: write an answer": "Comentar: escribe una respuesta",
  "Approved.": "Aprobado.",
  "Denied.": "Rechazado.",
  "Denied": "Rechazado",
  "Done": "Hecho",
  "Done.": "Hecho.",
  "Done: tells the conversation you've done it": "Hecho: le dice a la conversación que ya lo hiciste",
  "Open the script": "Abrir el script",
  "Approve and Deny are under the script": "Aprobar y Rechazar están debajo del script",
  "Read the whole script": "Leer el script completo",
  "Approve: the script runs once": "Aprobar: el script se ejecuta una vez",
  "Deny: the script doesn't run": "Rechazar: el script no se ejecuta",
  __patterns: [
    [/^(Approved|Denied) · (\d.*)$/, (_, a, t) => `${a === "Approved" ? "Aprobado" : "Rechazado"} · ${t}`],   // under a script the person answered (ui/stepask.js)
    [/^(\d+) jobs running$/, "$1 tareas en marcha"],
    [/^1 job running$/, "1 tarea en marcha"],
    [/^1 job running: show them$/, "1 tarea en marcha: mostrarla"],
    [/^(\d+) jobs running: show them$/, "$1 tareas en marcha: mostrarlas"],
    [/^Show the jobs \(1 job running\)$/, "Mostrar las tareas (1 en marcha)"],
    [/^Show the jobs \((\d+) jobs running\)$/, "Mostrar las tareas ($1 en marcha)"],
    [/^Hide the jobs \((\d+) jobs? running\)$/, "Ocultar las tareas ($1 en marcha)"],
    [/^(Approved|Denied|Done) · (Sent|Sending…)$/, (_, a, b) => `${(a === "Approved" ? "Aprobado" : a === "Done" ? "Hecho" : "Rechazado")} · ${b === "Sent" ? "Enviado" : "Enviando…"}`],
    [/^Couldn't send (Approved|Denied|Done)(?:: (.+))?$/, (_, a, e) => `No se pudo enviar ${(a === "Approved" ? "Aprobado" : a === "Done" ? "Hecho" : "Rechazado")}${e ? ": " + e : ""}`],
    [/^Answers \u201c(.+)\u201d$/, "Responde «$1»"],   // a choice's button on a waiting question (ui/quick.js)
    [/^(.{1,28}) · (Sent|Sending…)$/, (_, a, b) => `${({ Approved: "Aprobado", Denied: "Rechazado", Done: "Hecho" }[a] || a)} · ${b === "Sent" ? "Enviado" : "Enviando…"}`],
    [/^Couldn't (?:send|post) (?!it\b)(.{1,28}?)(?:: (.+))?$/, (_, a, e) => `No se pudo enviar ${({ Approved: "Aprobado", Denied: "Rechazado", Done: "Hecho" }[a] || a)}${e ? ": " + e : ""}`],
  ],
};
export default SELF;
