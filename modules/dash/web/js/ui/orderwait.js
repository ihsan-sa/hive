// The order cards that wait for the owner's press, counted for Home's line. Test run 13 (projects/goal-to-board): the line said "1 blocked on you", an agent's
// ask about one wish's four cards, while two cards of another wish waited on Orders with no ask behind them. The count is of the cards themselves, as the
// Orders page reads them (/api/orders), so a card no agent wrote an ask for still shows. Read at most once a minute, and only for a reader who has the Orders tab.
import { S, can, jget, emit } from "../core/store.js";
import { over } from "./orderlink.js";
const W = { at: 0, p: null };
export function loadOrdersWait() {
  if (!(S.app && S.app.orders) || !can("logins") || W.p || (S.ordersWait !== undefined && Date.now() - W.at < 60000)) return;
  W.at = Date.now();
  W.p = jget("/api/orders").then(v => ((v && v.orders) || []).filter(o => !over(o) && o.state === "waiting").length, () => S.ordersWait || 0)
    .then(n => { W.p = null; if (n !== S.ordersWait) { S.ordersWait = n; emit({ needs: true }); } });
}
/** How many order cards wait for the owner's press; 0 until read. */
export const ordersWait = () => (S.app && S.app.orders && can("logins") && S.ordersWait) || 0;
