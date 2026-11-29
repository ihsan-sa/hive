// Spanish: the words new with look A's Settings in six sections (views/settings.js saRender). Exact English keys.
const SELF = {
  "Accounts and limits": "Cuentas y límites",
  "Purchases": "Compras",
  "Devices and sign-in": "Dispositivos e inicio de sesión",
  "Advanced": "Avanzado",
  "Don't use this account": "No usar esta cuenta",
  "Weekly line": "Límite semanal",
  "Projects export and import": "Exportar e importar proyectos",
  "Models and power": "Modelos y energía",
  "Data and secrets": "Datos y secretos",
  "This Hive": "Este Hive",
  "Back to Settings": "Volver a Ajustes",
  "Weekly use not read yet": "El uso semanal aún no se ha leído",
  "Style": "Estilo",
  "For sites that turn agents away, like Etsy or Mouser: sign the Hive's browser in once and agents read the pages. They never buy, post or change anything. No banks or payment sites.": "Para sitios que rechazan a los agentes, como Etsy o Mouser: inicia sesión una vez en el navegador del Hive y los agentes leen las páginas. Nunca compran, publican ni cambian nada. Sin bancos ni sitios de pago.",
  __patterns: [
    [/^Don't use (?!this account$)(.+)$/, "No usar $1"],
    [/^(\d+(?:[.,]\d+)?%) of the week used$/, "$1 de la semana usado"],
  ],
};
export default SELF;
