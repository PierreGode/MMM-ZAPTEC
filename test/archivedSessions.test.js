"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { getArchivedSessions } = require("../archivedSessions");
const uuid = "ab12cd34-0000-4000-8000-0123456789ab";
const now = new Date("2026-12-02T18:00:00Z");
const valid = {
  id: "session-a",
  startDateTime: "2026-12-02T10:00:00+01:00",
  endDateTime: "2026-12-02T11:00:00+01:00",
  energy: 7.5
};
const request = (http, scope = { chargerId: uuid }) => getArchivedSessions(http, "fake", scope, 7, now);

test("requests a bounded, single scope; follows cursors and removes invalid/duplicated sessions", async () => {
  const calls = [];
  const second = { ...valid, id: "session-b" };
  const http = { get: async (url, options) => {
    assert.equal(url, "https://api.zaptec.com/api/sessions/archived");
    calls.push(options.params);
    return calls.length === 1
      ? { data: { sessions: [valid, { ...valid, id: "void", voided: true },
          { ...valid, id: "invalid", endDateTime: null },
          { ...valid, id: "zero", endDateTime: valid.startDateTime }], hasMore: true, cursor: "abc" } }
      : { data: { sessions: [valid, second], hasMore: false } };
  } };
  assert.deepEqual(await request(http), [valid, second]);
  assert.deepEqual(calls, [
    { From: "2026-11-25T18:00:00.000Z", To: now.toISOString(), ChargerId: uuid, PageSize: 200, Order: 1 },
    { From: "2026-11-25T18:00:00.000Z", To: now.toISOString(), ChargerId: uuid, PageSize: 200, Order: 1, Cursor: "abc" }
  ]);
});

test("fails closed for missing, multiple or invalid scope", async () => {
  const http = { get: () => assert.fail("no request should be made") };
  for (const scope of [null, {}, { chargerId: "bad" }, { chargerId: uuid, installationId: uuid }]) {
    await assert.rejects(request(http, scope), /exactly one Zaptec ID/);
  }
  await assert.rejects(getArchivedSessions(http, "fake", { chargerId: uuid }, 0, now), /1 to 90/);
});

test("handles nullable sessions and rejects a stuck cursor", async () => {
  assert.deepEqual(await request({ get: async () => ({ data: { sessions: null } }) }), []);
  await assert.rejects(request({ get: async () => ({
    data: { sessions: [], hasMore: true, cursor: "stuck" }
  }) }), /repeated history cursor/);
});
