// Where the preview panel reads a project file. The app reads its own /api/kb/; a live chat link's guest page (guest.js) points it at
// the link's own address (/si/<id>/api/kb/), which the server answers only inside the conversation's projects (dash.py live_file_open).
export let KB_API = "/api/kb/";
export const kbApiAt = (base) => { KB_API = base; };
