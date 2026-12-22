// fr: asks folded as probably not theirs now, or taken as one already put away (core/needs.js laterSays, views/yours.js, model.js OFF_COUNT). Exact English keys.
const SELF = {
  "Probably not yours now": "Sans doute plus pour toi",
  "Not in the count. Each says why; Show again keeps it on your list.": "Hors du compte. Chacune dit pourquoi ; Réafficher la garde dans ta liste.",
  "Show again": "Réafficher",
  "Looks done or past": "Semble fait ou passé",
  "An agent can do this": "Un agent peut le faire",
  "Nothing waits on it": "Rien n'en dépend",
  "Same as another one here": "Identique à une autre ici",
  "Folded": "Replié",
  "It looked like it isn't yours to do now": "Cela ne semblait pas être à toi de le faire maintenant",
  __patterns: [
    [/^Probably not yours now · (\d+)$/, (_, n) => `${SELF["Probably not yours now"]} · ${n}`],
    [/^Taken as the same one (\S+) put away(?: (.+?))?: “([\s\S]*)”$/, (_, w, d, t) => (w === "you" ? `Prise pour celle que tu as mise de côté${d ? ` (${d})` : ""} : « ${t} »` : `Prise pour celle que ${w} a mise de côté${d ? ` (${d})` : ""} : « ${t} »`)],
    [/^(Looks done or past|An agent can do this|Nothing waits on it|Same as another one here|Probably not yours now): ([\s\S]+)$/, (_, l, x) => `${SELF[l]} : ${x}`],
    [/^Folded: ([\s\S]+)$/, (_, x) => `${SELF.Folded} : ${x}`],
  ],
};
export default SELF;
