// es: Yes and No on the outward email card (rich/outward.js) and on a Needs you row that points at a waiting email (ui/outyes.js).
// Exact English keys, then the lines with an address or a subject in them.
const SELF = {
  "Yes, send…": "Sí, enviar…",
  "Yes, send": "Sí, enviar",
  "No": "No",
  "No (answer)": "No",
  "No, don't send": "No, no enviar",
  "Nothing changed": "No cambió nada",
  "It is cancelled now and never sent. The agent that asked is told in its thread.": "Se cancela ahora y nunca se envía. El agente que lo pidió se entera en su hilo.",
  "Why (optional, the agent reads this)": "Por qué (opcional, el agente lo lee)",
  "Why (optional)": "Por qué (opcional)",
  "this connection can't act on the Outbox": "esta conexión no puede actuar en la Bandeja de salida",
  "Not sent. The email is cancelled.": "No enviado. El correo está cancelado.",
  "Root's approval card isn't reachable from here; approve it from the thread in the app.": "La tarjeta de aprobación de root no se alcanza desde aquí; apruébalo desde el hilo en la app.",
  __patterns: [
    [/^Don't send the email to (\S+@\S+)\?$/, "¿No enviar el correo a $1?"],
    [/^Email to (\S+@\S+): (.+)$/, "Correo a $1: $2"],
    [/^Yes: send the email to (\S+@\S+) \(your approval card opens with it\)$/, "Sí: enviar el correo a $1 (se abre tu tarjeta de aprobación con él)"],
    [/^No: cancel the email to (\S+@\S+); it never goes$/, "No: cancelar el correo a $1; nunca sale"],
  ],
};
export default SELF;
