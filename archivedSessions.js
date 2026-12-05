"use strict";

const ENDPOINT = "https://api.zaptec.com/api/sessions/archived";
const SCOPES = { installationId: "InstallationId", chargerId: "ChargerId", authorizedUserId: "AuthorizedUserId" };
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const DAY_MS = 86400000;

async function getArchivedSessions(http, token, scope, days, now = new Date()) {
  const keys = Object.keys(scope || {});
  if (keys.length !== 1 || !Object.hasOwn(SCOPES, keys[0]) || !UUID.test(scope[keys[0]])) {
    throw new Error("Set chargeHistoryScope to exactly one Zaptec ID: installationId, chargerId, or authorizedUserId.");
  }
  if (!Number.isInteger(days) || days < 1 || days > 90) {
    throw new Error("Set chargeHistoryDays to an integer from 1 to 90.");
  }

  const params = {
    From: new Date(now.getTime() - days * DAY_MS).toISOString(),
    To: now.toISOString(),
    [SCOPES[keys[0]]]: scope[keys[0]],
    PageSize: 200,
    Order: 1 // Newest archive recognition time first, not necessarily newest end time.
  };
  const sessions = new Map();
  const cursors = new Set();
  for (let page = 0; page < 100; page++) {
    const { data } = await http.get(ENDPOINT, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
      params: { ...params },
      timeout: 10000
    });
    if ((!data || typeof data !== "object") || !("sessions" in data) || (data.sessions !== null && !Array.isArray(data.sessions))) {
      throw new Error("Unexpected Zaptec archived-session response.");
    }
    for (const session of data.sessions || []) {
      if (!session || !session.id || sessions.has(session.id) || session.voided || session.aborted ||
          !session.startDateTime || !session.endDateTime || !Number.isFinite(session.energy) ||
          session.energy < 0 || !Number.isFinite(Date.parse(session.startDateTime)) ||
          !Number.isFinite(Date.parse(session.endDateTime)) ||
          Date.parse(session.endDateTime) <= Date.parse(session.startDateTime)) {
        continue;
      }
      sessions.set(session.id, session);
    }
    if (!data.hasMore) return [...sessions.values()];
    if (typeof data.cursor !== "string" || !data.cursor || cursors.has(data.cursor)) {
      throw new Error("Zaptec returned a missing or repeated history cursor.");
    }
    cursors.add(data.cursor);
    params.Cursor = data.cursor;
  }
  throw new Error("Zaptec history exceeded 100 pages. Reduce chargeHistoryDays or narrow chargeHistoryScope.");
}

function safeZaptecError(error) {
  // Axios errors can embed request headers (token or credentials).
  if (error.response) return `HTTP ${error.response.status}`;
  if (error.isAxiosError) return "Zaptec request failed";
  return error.message;
}

module.exports = { getArchivedSessions, safeZaptecError, DAY_MS };
