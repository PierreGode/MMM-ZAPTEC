"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

function load(file, globals) {
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "..", file), "utf8"), globals);
}
test("history socket maps archive fields and keeps status usable without a history scope", async () => {
  let instance;
  const messages = [];
  const axios = async () => ({ status: 200, data: { Data: [{ Id: "charger" }] } });
  axios.get = async () => ({ data: { sessions: [
    { id: "a", startDateTime: "2026-12-01T10:00:00Z", endDateTime: "2026-12-01T11:00:00Z", energy: 4 },
    { id: "b", startDateTime: "2026-12-02T10:00:00Z", endDateTime: "2026-12-02T11:00:00Z", energy: 9 }
  ] } });
  load("node_helper.js", {
    require: name => ({ node_helper: { create: obj => (instance = obj) }, axios,
      "./archivedSessions": require("../archivedSessions") })[name],
    module: {}, console: { log() {} }
  });
  instance.sendSocketNotification = (name, data) => messages.push({ name, data });
  instance.bearerToken = "fake";
  instance.config = { enableChargeHistory: true, showHistoryEntries: 1,
    chargeHistoryScope: { chargerId: "ab12cd34-0000-4000-8000-0123456789ab" } };
  instance.socketNotificationReceived("GET_CHARGE_HISTORY");
  await new Promise(setImmediate);
  assert.equal(messages[0].name, "CHARGE_HISTORY_RESULT");
  assert.equal(messages[0].data.chargeHistoryData.length, 1);
  assert.equal(messages[0].data.chargeHistoryData[0].Energy, 9);
  instance.config.chargeHistoryScope = null;
  instance.socketNotificationReceived("GET_CHARGE_HISTORY");
  instance.socketNotificationReceived("GET_CHARGER_DATA");
  await new Promise(setImmediate);
  assert.match(messages.find(({ data }) => data.error).data.error, /exactly one/);
  assert.equal(messages.some(({ name }) => name === "CHARGER_DATA_RESULT"), true);
});

test("renders newest first without applying a fixed timezone offset", () => {
  let instance;
  function element() { return { children: [], appendChild(child) { this.children.push(child); } }; }
  load("MMM-ZAPTEC.js", {
    Module: { register: (_, obj) => (instance = obj) }, document: { createElement: element }
  });
  instance.config = { ...instance.defaults, charger: "all", enableChargeHistory: true, showHistoryEntries: 1 };
  instance.translations = { eng: { available: "Available", charger: "Charger" } };
  instance.chargerData = [{ OperatingMode: 1 }];
  instance.chargeHistoryData = [
    { StartDateTime: "2026-12-02T09:30:00+01:00", EndDateTime: "2026-12-02T10:30:00+01:00", Energy: 9 },
    { StartDateTime: "2026-12-01T09:30:00Z", EndDateTime: "2026-12-01T10:30:00Z", Energy: 4 }
  ];
  const entries = instance.getDom().children[1].children[1].children;
  assert.equal(entries.length, 1);
  const localStart = new Intl.DateTimeFormat(undefined, { month: "numeric", day: "numeric",
    hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date("2026-12-02T08:30:00Z"));
  assert.ok(entries[0].innerHTML.startsWith(localStart));
  assert.match(entries[0].innerHTML, /9 kWh/);
});
