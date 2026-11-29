// Italian: the words new with look A's Settings in six sections (views/settings.js saRender). Exact English keys.
const SELF = {
  "Accounts and limits": "Account e limiti",
  "Purchases": "Acquisti",
  "Devices and sign-in": "Dispositivi e accesso",
  "Advanced": "Avanzate",
  "Don't use this account": "Non usare questo account",
  "Weekly line": "Soglia settimanale",
  "Projects export and import": "Esporta e importa progetti",
  "Models and power": "Modelli e alimentazione",
  "Data and secrets": "Dati e segreti",
  "This Hive": "Questo Hive",
  "Back to Settings": "Torna alle impostazioni",
  "Weekly use not read yet": "Uso settimanale non ancora letto",
  "Style": "Stile",
  "For sites that turn agents away, like Etsy or Mouser: sign the Hive's browser in once and agents read the pages. They never buy, post or change anything. No banks or payment sites.": "Per i siti che respingono gli agenti, come Etsy o Mouser: accedi una volta con il browser dell’Hive e gli agenti leggono le pagine. Non comprano, pubblicano o modificano mai nulla. Niente banche o siti di pagamento.",
  __patterns: [
    [/^Don't use (?!this account$)(.+)$/, "Non usare $1"],
    [/^(\d+(?:[.,]\d+)?%) of the week used$/, "$1 della settimana usato"],
  ],
};
export default SELF;
