// The cube in the corner of Studio's 3D view (model3d.js): it turns with the model, and a press on a side looks at the model from there. It is drawn with CSS, so it costs the picture nothing.
//   viewCube(look) → { node, turn(camera) }     look([x, y, z]): from which side, in the view's own axes (Y up)
import { h, tr } from "../core/dom.js";

// A side's name, where it is looked at from, and how its square is put on the cube.
const SIDES = [["Top", [0, 1, 0.0001], "rotateX(90deg)"], ["Front", [0, 0, 1], ""], ["Right", [1, 0, 0], "rotateY(90deg)"], ["Rear", [0, 0, -1], "rotateY(180deg)"], ["Left", [-1, 0, 0], "rotateY(-90deg)"], ["Below", [0, -1, 0.0001], "rotateX(-90deg)"]];

export function viewCube(look) {
  const cube = h("div", { class: "vc-cube" }, ...SIDES.map(([name, dir, put]) => {
    const b = h("button", { type: "button", class: "vc-side", title: "Look from " + name.toLowerCase(), style: `transform:${put} translateZ(var(--vc))` }, tr(name)); b.addEventListener("click", () => look(dir)); return b;
  }));
  let was = "";
  return {
    node: h("div", { class: "vc", role: "group", "aria-label": "Views" }, cube),
    /** The camera's turn, with CSS's Y the other way up. */
    turn(camera) {
      const e = camera.matrixWorldInverse.elements, m = [e[0], -e[1], e[2], 0, -e[4], e[5], -e[6], 0, e[8], -e[9], e[10], 0, 0, 0, 0, 1].map(v => +v.toFixed(4) + 0).join();
      if (m !== was) cube.style.transform = `matrix3d(${was = m})`;
    },
  };
}
