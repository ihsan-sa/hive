// es: Rules and judgement, the part of a chat's side panel that shows what its agents were told, decided and were stopped on (js/preview/told.js). Exact English keys.
const N = n => Number(n.replace(/,/g, "")).toLocaleString("es-ES");
const SELF = {
  "Rules and judgement": "Reglas y criterio propio",
  "Told at the start": "Dicho al empezar",
  "Decided without asking": "Decidido sin preguntar",
  "Stopped by a check": "Frenado por un control",
  "From the page every agent starts with": "De la página con la que empieza cada agente",
  "From the agents' memory list": "De la lista de memoria de los agentes",
  "From the message that started it": "Del mensaje que lo puso en marcha",
  "The check on posts": "El control de lo que publica",
  "The check on waiting": "El control de las esperas",
  "The GitHub block list": "La lista de bloqueo de GitHub",
  "The check for new messages": "El control de mensajes nuevos",
  "The check at the end of a turn": "El control al final de un turno",
  "A check": "Un control",
  "Change this": "Cambiar esto",
  "Start a chat about changing this. Nothing is sent until you press Send.": "Abre un chat para cambiar esto. No se envía nada hasta que pulses Enviar.",
  "Couldn't load these.": "No se pudieron cargar.",
  __patterns: [
    [/^(up to )?([\d,]+) rules?, ([\d,]+) hard limits?$/, (_, u, r, l) => `${u ? "hasta " : ""}` + (r === "1" ? `${N(r)} regla` : `${N(r)} reglas`) + ", " + (l === "1" ? `${N(l)} límite estricto` : `${N(l)} límites estrictos`)],
    [/^([\d,]+) hard limits?$/, (_, n) => (n === "1" ? `${N(n)} límite estricto` : `${N(n)} límites estrictos`)],
    [/^([\d,]+) rules? on how to act$/, (_, n) => (n === "1" ? `${N(n)} regla sobre cómo actuar` : `${N(n)} reglas sobre cómo actuar`)],
    [/^([\d,]+) lines? on how things work here$/, (_, n) => (n === "1" ? `${N(n)} línea sobre cómo funcionan las cosas aquí` : `${N(n)} líneas sobre cómo funcionan las cosas aquí`)],
    [/^([\d,]+) lines? not sorted yet$/, (_, n) => (n === "1" ? `${N(n)} línea sin clasificar` : `${N(n)} líneas sin clasificar`)],
    [/^([\d,]+) words? in all(?:, with ([\d,]+) facts? about you)?$/, (_, n, f) => (n === "1" ? `${N(n)} palabra en total` : `${N(n)} palabras en total`) + (f ? (f === "1" ? `, con ${N(f)} dato sobre ti` : `, con ${N(f)} datos sobre ti`) : "")],
    [/^([\d,]+) things?$/, (_, n) => (n === "1" ? `${N(n)} cosa` : `${N(n)} cosas`)],
    [/^([\d,]+) times?$/, (_, n) => (n === "1" ? `${N(n)} vez` : `${N(n)} veces`)],
    [/^And ([\d,]+) earlier agents?$/, (_, n) => (n === "1" ? `Y ${N(n)} agente anterior` : `Y ${N(n)} agentes anteriores`)],
  ],
};
export default SELF;
