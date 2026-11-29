// Brazilian Portuguese: the words new with look A's Settings in six sections (views/settings.js saRender). Exact English keys.
const SELF = {
  "Accounts and limits": "Contas e limites",
  "Purchases": "Compras",
  "Devices and sign-in": "Dispositivos e acesso",
  "Advanced": "Avançado",
  "Don't use this account": "Não usar esta conta",
  "Weekly line": "Limite semanal",
  "Projects export and import": "Exportar e importar projetos",
  "Models and power": "Modelos e energia",
  "Data and secrets": "Dados e segredos",
  "This Hive": "Este Hive",
  "Back to Settings": "Voltar para os Ajustes",
  "Weekly use not read yet": "O uso da semana ainda não foi lido",
  "Style": "Estilo",
  "For sites that turn agents away, like Etsy or Mouser: sign the Hive's browser in once and agents read the pages. They never buy, post or change anything. No banks or payment sites.": "Para sites que recusam agentes, como Etsy ou Mouser: entre uma vez pelo navegador do Hive e os agentes leem as páginas. Eles nunca compram, publicam nem mudam nada. Nada de bancos ou sites de pagamento.",
  __patterns: [
    [/^Don't use (?!this account$)(.+)$/, "Não usar $1"],
    [/^(\d+(?:[.,]\d+)?%) of the week used$/, "$1 da semana usado"],
  ],
};
export default SELF;
