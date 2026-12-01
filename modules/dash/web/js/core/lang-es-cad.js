// es: the CAD viewer's comments (preview/cad.js notes2d) and the 3D viewer (preview/model3d.js): status, hint and error lines set by hand.
// Exact English keys; an error's own message follows the key untranslated.
const SELF = {
  "Comments": "Comentarios",
  "Comments pinned to the design": "Comentarios fijados en el diseño",
  "Comments couldn't be read:": "No se pudieron leer los comentarios:",
  "Click where the comment goes (Esc cancels)": "Haz clic donde va el comentario (Esc cancela)",
  "Click the part to comment on (Esc cancels)": "Haz clic en la pieza que quieres comentar (Esc cancela)",
  "That didn't save:": "No se guardó:",
  "The 3D viewer didn't load:": "El visor 3D no cargó:",
  "The 3D model couldn't be drawn:": "No se pudo dibujar el modelo 3D:",
  "A project's .gltf doesn't show here yet; attach it, or export a .glb.": "El .gltf de un proyecto todavía no se muestra aquí; adjúntalo o exporta un .glb.",
  "It couldn't be read as 3D:": "No se pudo leer como 3D:",
  __patterns: [
    [/^(\d+) open comments?$/, (_, n) => n === "1" ? "1 comentario abierto" : `${n} comentarios abiertos`],   // preview/cad.js Comments tool title
    [/^(\d+) of (\d+)$/, "$1 de $2"],   // preview/model3d.js parts tree count while a search filters it
    [/^(\d+) parts? · click a part to select it, double-click to zoom to it · drag to turn, right-drag to pan$/,
      (_, n) => `${n} ${n === "1" ? "pieza" : "piezas"} · haz clic en una pieza para seleccionarla, doble clic para acercarte · arrastra para girar, arrastra con el botón derecho para desplazar`],
  ],
};
export default SELF;
