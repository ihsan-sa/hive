// pt: Rules and judgement, the part of a chat's side panel that shows what its agents were told, decided and were stopped on (js/preview/told.js). Exact English keys.
const N = n => Number(n.replace(/,/g, "")).toLocaleString("pt-BR");
const SELF = {
  "Rules and judgement": "Regras e critério próprio",
  "Told at the start": "Dito no início",
  "Decided without asking": "Decidido sem perguntar",
  "Stopped by a check": "Barrado por uma verificação",
  "From the page every agent starts with": "Da página com que todo agente começa",
  "From the agents' memory list": "Da lista de memória dos agentes",
  "From the message that started it": "Da mensagem que o iniciou",
  "The check on posts": "A verificação do que ele publica",
  "The check on waiting": "A verificação das esperas",
  "The GitHub block list": "A lista de bloqueio do GitHub",
  "The check for new messages": "A verificação de mensagens novas",
  "The check at the end of a turn": "A verificação no fim de um turno",
  "A check": "Uma verificação",
  "Change this": "Mudar isto",
  "Start a chat about changing this. Nothing is sent until you press Send.": "Abre um chat para mudar isto. Nada é enviado até você apertar Enviar.",
  "Couldn't load these.": "Não foi possível carregar.",
  __patterns: [
    [/^(up to )?([\d,]+) rules?, ([\d,]+) hard limits?$/, (_, u, r, l) => `${u ? "até " : ""}` + (r === "1" ? `${N(r)} regra` : `${N(r)} regras`) + ", " + (l === "1" ? `${N(l)} limite rígido` : `${N(l)} limites rígidos`)],
    [/^([\d,]+) hard limits?$/, (_, n) => (n === "1" ? `${N(n)} limite rígido` : `${N(n)} limites rígidos`)],
    [/^([\d,]+) rules? on how to act$/, (_, n) => (n === "1" ? `${N(n)} regra sobre como agir` : `${N(n)} regras sobre como agir`)],
    [/^([\d,]+) lines? on how things work here$/, (_, n) => (n === "1" ? `${N(n)} linha sobre como as coisas funcionam aqui` : `${N(n)} linhas sobre como as coisas funcionam aqui`)],
    [/^([\d,]+) lines? not sorted yet$/, (_, n) => (n === "1" ? `${N(n)} linha ainda não classificada` : `${N(n)} linhas ainda não classificadas`)],
    [/^([\d,]+) words? in all(?:, with ([\d,]+) facts? about you)?$/, (_, n, f) => (n === "1" ? `${N(n)} palavra no total` : `${N(n)} palavras no total`) + (f ? (f === "1" ? `, com ${N(f)} fato sobre você` : `, com ${N(f)} fatos sobre você`) : "")],
    [/^([\d,]+) things?$/, (_, n) => (n === "1" ? `${N(n)} coisa` : `${N(n)} coisas`)],
    [/^([\d,]+) times?$/, (_, n) => (n === "1" ? `${N(n)} vez` : `${N(n)} vezes`)],
    [/^And ([\d,]+) earlier agents?$/, (_, n) => (n === "1" ? `E ${N(n)} agente anterior` : `E ${N(n)} agentes anteriores`)],
  ],
};
export default SELF;
