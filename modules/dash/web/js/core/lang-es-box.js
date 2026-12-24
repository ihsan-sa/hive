// es: words of the sends that go through root's signed box (ui/writer.js Ask, ui/docviewer.js notes, ui/feedback.js, ui/message.js Edit)
const W = {
  "Ask in your message box": "Pregunta en tu cuadro de mensaje",
  "Ask the old machine again for what failed, once its cause is fixed": "Vuelve a pedir a la máquina antigua lo que falló, una vez arreglada la causa",
  "Copies your words and opens your signed box replying to this message: paste them, change them and send": "Copia tus palabras y abre tu cuadro firmado respondiendo a este mensaje: pégalas, cámbialas y envía",
  "Drafted for you: copy it into the box and change what you like.": "Redactado para ti: cópialo en el cuadro y cambia lo que quieras.",
  "Feedback form": "Formulario de comentarios",
  "File editor": "Editor de archivos",
  "Make public": "Hacer pública",
  "Make public…": "Hacer pública…",
  "Reply in your message box": "Responde en tu cuadro de mensaje",
  "Send again": "Enviar de nuevo",
  "The pictures of your boxes didn't attach": "Las imágenes de tus recuadros no se adjuntaron",
  "the dash didn't take it": "el panel no lo aceptó",
  "This goes to your own Hive, in the conversation called feedback, signed as you by root's box. The picture and the page go under it. It isn't sent to the makers of Hive.": "Esto va a tu propio Hive, a la conversación llamada feedback, firmado por ti mediante el cuadro de root. La imagen y la página van debajo. No se envía a los creadores de Hive.",
  // the file preview's notes through the box (preview/markup.js, ab923 1201): js/preview isn't in lang_left's scan, so these are by hand
  "A draft: it goes to the chat only when you press Send.": "Un borrador: va al chat solo cuando pulsas Enviar.",
  "Drafts: they go to the chat only when you press Send.": "Borradores: van al chat solo cuando pulsas Enviar.",
  "Open in the browser's PDF viewer": "Abrir en el visor de PDF del navegador",
  __patterns: [[/^Send (\d+) notes…$/, "Enviar $1 notas…"], [/^Copy (\d+) notes$/, "Copiar $1 notas"]],
  "Pause…": "Pausar…",
  "Pause": "Pausar",
  "Pause all…": "Pausar todas…",
  "Pause all": "Pausar todas",
  "Pause every demo Hive?": "¿Pausar todas las Hives de demo?",
  "Its agents' calls to Claude are refused with \"paused by the owner\" until you resume. The Hive, its files and its guests stay.": "Las llamadas de sus agentes a Claude se rechazan con \"paused by the owner\" hasta que la reanudes. La Hive, sus archivos y sus invitados se quedan.",
  "Their agents' calls to Claude are refused with \"paused by the owner\" until you resume. The Hives, their files and their guests stay.": "Las llamadas de sus agentes a Claude se rechazan con \"paused by the owner\" hasta que las reanudes. Las Hives, sus archivos y sus invitados se quedan.",
  "% of this account's week (100 = no cap)": "% de la semana de esta cuenta (100 = sin límite)",
  "The demo Hives together stop drawing from this account once they used this much of its week; calls go to the other accounts.": "Las Hives de demo dejan de usar esta cuenta cuando entre todas gastan esta parte de su semana; las llamadas van a las otras cuentas.",
  "This box takes a pasted picture only with the cursor in it. The cursor is in it now: press Ctrl+V again.": "Este cuadro solo acepta una imagen pegada con el cursor dentro. El cursor ya está dentro: pulsa Ctrl+V otra vez.",   // ui/rootbox.js boxFiles
  "Another Claude account is signed in here than the one this was set up with, so your Hive isn't using it. Sign in again with the account you want. If you didn't change it, an agent may have.": "Aquí hay una cuenta de Claude distinta de la que se configuró, así que tu Hive no la usa. Vuelve a iniciar sesión con la cuenta que quieras. Si no la cambiaste tú, puede que lo hiciera un agente.",
};
export default W;
