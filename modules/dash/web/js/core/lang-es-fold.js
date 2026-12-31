// es: a conversation's folds (comms.js foldWords, foldRow); design pass 2026-12-04 #13 (ui-redesign R-1203-o).
// "3 messages between Agent A and Agent B", "Hide 1 update from Agent C": the names as the message heads say them (Agent X), the rest kept.
const W = {
  "to": "a",
  "Fold them back into one line": "Volver a plegarlos en una línea",
  "Show them here": "Mostrarlos aquí",
  // Start, step 1: the plan line (js/views/start.js noPlanLine; nightly 2026-12-04).
  "No plan yet? Agents need a paid one:": "¿Aún sin plan? Los agentes necesitan uno de pago:",
  "No plan yet? Your Hive needs a paid one:": "¿Aún sin plan? Tu Hive necesita uno de pago:",
  "Claude Pro or Max": "Claude Pro o Max",
  ". Sign in once you have it.": ". Inicia sesión cuando lo tengas.",
  "ChatGPT Plus or Pro": "ChatGPT Plus o Pro",
  ", or an API key with credit from": ", o una clave de API con saldo de",
  "or": "o",
  ". Any one of them is enough.": ". Con cualquiera de ellos basta.",
  "Anthropic": "Anthropic",
  "OpenRouter": "OpenRouter",
  // Share this result: the share-link notices (js/ui/share.js onOk; nightly 2026-12-05, lang_notices).
  "Email it": "Enviar por correo",
  "Not done": "No se hizo",
  "Add at least one email": "Añade al menos un correo",
  "Link made and copied.": "Enlace creado y copiado.",
  "Link made.": "Enlace creado.",
  "Anyone who has it can read the page.": "Cualquiera que lo tenga puede leer la página.",
  "Send it with Email it; only those emails can open it.": "Envíalo con Enviar por correo; solo esos correos pueden abrirlo.",
  "It shows the conversation as it is now; Turn off ends it.": "Muestra la conversación tal como está ahora; Desactivar lo termina.",
};
const nm = w => w.replace(/\bAgent ([A-Z]{1,2})\b/g, "Agente $1").replace(/ and /g, " y ");
const N = (n, k) => k === "u" ? (n === 1 ? "1 actualización" : `${n} actualizaciones`) : (n === 1 ? "1 mensaje" : `${n} mensajes`);
const say = (n, k, x, w) => N(n, k) + (x === "between agents" ? " entre agentes" : x === "behind the scenes" ? " entre bastidores" : w ? (x === "between" ? " entre " : " de ") + nm(w) : "");
const fold = (h, n, k, x, w) => (h ? "Ocultar " : "") + say(n, k, x, w);
export default {
  ...W,
  "Today and yesterday": "Hoy y ayer",
  "What moved today and yesterday, by project. Click a project's name for the whole picture.": "Lo que se movió hoy y ayer, por proyecto. Haz clic en el nombre de un proyecto para ver todo.",
  __patterns: [
    [/^(\d+) more tracks$/, "$1 pistas más"],   // a project's fold of tracks at phone width (tracks.js trackBlocks, design pass 1220 #6); n is always 2 or more
    [/^(\d+) more projects$/, "$1 proyectos más"],   // the home's days past the first few projects (ui/homedays.js); 2 or more
    [/^(\d+) more chats$/, "$1 chats más"],   // a project's other chats that day (ui/homedays.js); 2 or more
    [/^1 more chat$/, "1 chat más"], [/^(\d+) chats had new messages$/, "$1 chats tuvieron mensajes nuevos"], [/^had new messages\.$/, "tuvo mensajes nuevos."], [/^Machine notices$/, "Avisos del sistema"],
    // the title's orange dot (comms.js titleBtn, design pass #15): its count, on hover and to a screen reader
    [/^(\d+) hidden: open for the way to show them$/, (_, n) => `${n} mensajes ocultos: ábrelo para ver cómo mostrarlos`],
    [/^(Hide )?(\d+) (?:(message|update)s?)(?: (between agents|behind the scenes)| (between|from) (.+))?$/, (_, h, n, k, a, b, w) => fold(!!h, +n, k === "update" ? "u" : "m", a || b, w)],
  ],
};
