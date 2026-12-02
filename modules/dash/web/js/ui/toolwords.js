// The words for a connector's and a shop's state, shared by Settings › Connectors (views/settings.js) and the tools catalog
// (#modules/tools, views/modules.js), so the two pages never say one state two ways. Each is [statusLabel key, words].
export const CONN_STATE = { on: ["working", "Running"], ready: ["queued", "Ready to turn on"], usable: ["working", "Ready to use"], nothing: ["off", "Nothing to turn on"],
  off: ["off", "Not set up"], two_way: ["off", "Needs a separate account first"], cant_load: ["failed", "Can't load"], token_missing: ["stuck", "Token missing"],
  restarting: ["stuck", "Keeps restarting"] };
export const CONN_HINT = { on: "Its service is running.", ready: "It has what it needs from you. An agent or a terminal turns it on.", off: "It isn't set up yet. Its row says what it needs.",
  usable: "Nothing to turn on: the agent can use it now.", nothing: "It has no service to turn on. An agent sets it up when you ask.",
  restarting: "Its service keeps starting over, so it may be failing. Ask an agent to look.",
  two_way: "It would let messages from outside reach the Hive, so it stays off until it can run under a separate account on this computer.",
  cant_load: "Its code is missing or its service failed. Remove the connectors and add them again, or ask an agent.", token_missing: "It was on, and its saved token is gone. Paste it again." };
export const SHOP_STATE = { in: ["working", "Signed in"], out: ["failed", "Signed out"], down: ["failed", "Not running"], unknown: ["stuck", "Couldn't check"],
  checking: ["queued", "Checking…"], absent: ["off", "Not set up"] };
