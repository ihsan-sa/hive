// French: the words new with look A's Settings in six sections (views/settings.js saRender). Exact English keys.
const SELF = {
  "Accounts and limits": "Comptes et limites",
  "Purchases": "Achats",
  "Devices and sign-in": "Appareils et connexion",
  "Advanced": "Avancé",
  "Don't use this account": "Ne pas utiliser ce compte",
  "Weekly line": "Seuil hebdomadaire",
  "Projects export and import": "Exporter et importer des projets",
  "Models and power": "Modèles et alimentation",
  "Data and secrets": "Données et secrets",
  "This Hive": "Ce Hive",
  "Back to Settings": "Retour aux réglages",
  "Weekly use not read yet": "Utilisation de la semaine pas encore lue",
  "Style": "Style",
  "For sites that turn agents away, like Etsy or Mouser: sign the Hive's browser in once and agents read the pages. They never buy, post or change anything. No banks or payment sites.": "Pour les sites qui refusent les agents, comme Etsy ou Mouser : connectez le navigateur du Hive une fois et les agents lisent les pages. Ils n’achètent, ne publient et ne modifient jamais rien. Pas de banques ni de sites de paiement.",
  __patterns: [
    [/^Don't use (?!this account$)(.+)$/, "Ne pas utiliser $1"],
    [/^(\d+(?:[.,]\d+)?%) of the week used$/, "$1 de la semaine utilisé"],
  ],
};
export default SELF;
