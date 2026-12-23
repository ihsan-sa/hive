// es: the CAD viewer's comments (preview/cad.js notes2d) and the 3D viewer (preview/model3d.js): status, hint and error lines set by hand.
// Exact English keys; an error's own message follows the key untranslated.
const SELF = {
  "Comments": "Comentarios",
  "Comments pinned to the design": "Comentarios fijados en el diseño",
  "Comments couldn't be read:": "No se pudieron leer los comentarios:",
  "Click a part or drag a box · Esc stops": "Haz clic en una pieza o arrastra un recuadro · Esc termina",
  "Tap a part or drag a box · + Comment stops": "Toca una pieza o arrastra un recuadro · + Comment termina",
  "Tap a part to comment · + Comment stops": "Toca una pieza para comentar · + Comment termina",
  "Click a part to comment · Esc stops": "Haz clic en una pieza para comentar · Esc termina",
  "That didn't save:": "No se guardó:",
  "Enter adds · Ctrl+Enter sends · Esc cancels": "Enter añade · Ctrl+Enter envía · Esc cancela",
  "Enter adds · ⌘Enter sends · Esc cancels": "Enter añade · ⌘Enter envía · Esc cancela",
  "Delete?": "¿Borrar?",
  "The 3D viewer didn't load:": "El visor 3D no cargó:",
  "The 3D model couldn't be drawn:": "No se pudo dibujar el modelo 3D:",
  "A project's .gltf doesn't show here yet; attach it, or export a .glb.": "El .gltf de un proyecto todavía no se muestra aquí; adjúntalo o exporta un .glb.",
  "It couldn't be read as 3D:": "No se pudo leer como 3D:",
  __patterns: [
    [/^(\d+) open comments?$/, (_, n) => n === "1" ? "1 comentario abierto" : `${n} comentarios abiertos`],   // preview/cad.js Comments tool title
    [/^(\d+) of (\d+)$/, "$1 de $2"],   // preview/model3d.js parts tree count while a search filters it
    [/^(\d+) parts? · click a part to select it, double-click to zoom to it · drag to turn, right-drag to pan$/,
      (_, n) => `${n} ${n === "1" ? "pieza" : "piezas"} · haz clic en una pieza para seleccionarla, doble clic para acercarte · arrastra para girar, arrastra con el botón derecho para desplazar`],
    [/^(\d+) parts? · tap a part to select it · drag to turn, two fingers to move or zoom$/,
      (_, n) => `${n} ${n === "1" ? "pieza" : "piezas"} · toca una pieza para seleccionarla · arrastra para girar, dos dedos para mover o acercar`],
  ],
};
export default SELF;
