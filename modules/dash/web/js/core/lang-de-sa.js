// German: the words new with look A's Settings in six sections (views/settings.js saRender). Exact English keys.
const SELF = {
  "Accounts and limits": "Konten und Limits",
  "Purchases": "Einkäufe",
  "Devices and sign-in": "Geräte und Anmeldung",
  "Advanced": "Erweitert",
  "Don't use this account": "Dieses Konto nicht verwenden",
  "Weekly line": "Wochengrenze",
  "Projects export and import": "Projekte exportieren und importieren",
  "Models and power": "Modelle und Energie",
  "Data and secrets": "Daten und Geheimnisse",
  "This Hive": "Dieser Hive",
  "Back to Settings": "Zurück zu den Einstellungen",
  "Weekly use not read yet": "Wochennutzung noch nicht gelesen",
  "Style": "Stil",
  "For sites that turn agents away, like Etsy or Mouser: sign the Hive's browser in once and agents read the pages. They never buy, post or change anything. No banks or payment sites.": "Für Seiten, die Agenten abweisen, etwa Etsy oder Mouser: Melde den Browser des Hive einmal an, dann lesen Agenten die Seiten. Sie kaufen, posten oder ändern nie etwas. Keine Banken oder Zahlungsseiten.",
  __patterns: [
    [/^Don't use (?!this account$)(.+)$/, "$1 nicht verwenden"],
    [/^(\d+(?:[.,]\d+)?%) of the week used$/, "$1 der Woche verbraucht"],
  ],
};
export default SELF;
