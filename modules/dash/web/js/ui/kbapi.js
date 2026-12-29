// Where the preview panel reads a project file. The app reads its own /api/kb/; a live chat link's guest page (guest.js) points it at
// the link's own address (/si/<id>/api/kb/), which the server answers only inside the conversation's projects (dash.py live_file_open).
export let KB_API = "/api/kb/";
export const kbApiAt = (base) => { KB_API = base; };
// Where a drawing is asked for (preview/design.js, preview/chip.js). On a guest's page only a chip's layout answers there (dash.py live_layout).
export let CAD_API = "/api/cad/";
export const cadApiAt = (base) => { CAD_API = base; };
/** Whether a sign-in (S.app) may save a file: the server refuses /api/kb/save from a limited and a view-only one, so neither is offered Edit. One that ran out keeps it, and is told to sign in again. */
export const mayEdit = app => !["view", "limited"].includes(app?.mode);
