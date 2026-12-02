const NodeHelper = require("node_helper");
const axios = require("axios");
const { getArchivedSessions, safeZaptecError } = require("./archivedSessions");
module.exports = NodeHelper.create({
  start: function() {
    console.log(`Starting helper: ${this.name}`);
  },

  setConfig: function(config) {
    this.config = config;
    this.username = config.username;
    this.password = config.password;
  },

  scheduleDataRefresh: function() {
    if (this.refreshTimer) return;
    const refresh = () => {
      this.socketNotificationReceived("GET_CHARGER_DATA");
      if (this.config.enableChargeHistory) this.getChargeHistory();
    };
    refresh();
    this.refreshTimer = setInterval(refresh, 300000);
  },

  refreshBearerToken: function() {
    console.log("Refreshing bearer token");
    const self = this;

    const encodedCredentials = Buffer.from(`${this.config.username}:${this.config.password}`).toString('base64');

    const options = {
      method: "POST",
      url: "https://api.zaptec.com/oauth/token",
      headers: {
        "accept": "application/json",
        "content-type": "application/x-www-form-urlencoded",
        "Authorization": `Basic ${encodedCredentials}`
      },
      data: `grant_type=password&username=${encodeURIComponent(this.config.username)}&password=${encodeURIComponent(this.config.password)}`
    };
axios(options)
    .then(function(response) {
      if (response.status === 200) {
        self.bearerToken = response.data.access_token;
        console.log("Got Zaptec bearer token");
        self.scheduleDataRefresh(); // Schedule data refresh after getting the token
      } else {
        console.error(`Error getting bearer token: ${response.statusText}`);
      }
    })
      .catch(function(error) {
        console.error(`Error getting bearer token: ${safeZaptecError(error)}`);
      })
      .finally(function() {
        setTimeout(() => {
          self.refreshBearerToken();
        }, 86400000); // Refresh every 24 hours
      });
  },

socketNotificationReceived: function(notification, payload) {

  if (notification === "SET_CONFIG") {
    this.setConfig(payload);
    if (!this.configured) {
      this.configured = true;
      this.refreshBearerToken();
    }
  } else if (notification === "GET_CHARGER_DATA") {
    if (this.bearerToken) {
      const options = {
        method: "GET",
        url: "https://api.zaptec.com/api/chargers",
        headers: {
          "Authorization": `Bearer ${this.bearerToken}`,
          "accept": "text/plain"
        }
      };
      this.makeRequest(options);
    } else {
      console.error("Error: Bearer token not set. Please authenticate with Zaptec API first.");
    }
  } else if (notification === "GET_CHARGE_HISTORY") {
    if (this.bearerToken) {
      this.getChargeHistory();
    } else {
      console.error("Error: Bearer token not set. Please authenticate with Zaptec API first.");
    }
  }
},

  getChargeHistory: async function() {
    if (!this.config.enableChargeHistory || this.historyInFlight) return;
    this.historyInFlight = true;
    try {
      const sessions = await getArchivedSessions(
        axios, this.bearerToken, this.config.chargeHistoryScope, this.config.chargeHistoryDays ?? 30
      );
      const chargeHistoryData = sessions
        .sort((a, b) => Date.parse(b.endDateTime) - Date.parse(a.endDateTime))
        .slice(0, this.config.showHistoryEntries ?? 5)
        .map(({ startDateTime, endDateTime, energy }) => ({
          StartDateTime: startDateTime, EndDateTime: endDateTime, Energy: energy
        }));
      this.sendSocketNotification("CHARGE_HISTORY_RESULT", { chargeHistoryData });
    } catch (error) {
      this.sendSocketNotification("CHARGE_HISTORY_RESULT", { error: safeZaptecError(error) });
    } finally {
      this.historyInFlight = false;
    }
  },
  makeRequest: function(options) {
    const self = this;
    axios(options)
      .then(function(response) {
        if (response.status === 200) {
          const chargerData = response.data.Data;
          console.log("Got Zaptec charger data");
          self.sendSocketNotification("CHARGER_DATA_RESULT", { chargerData: chargerData });
        } else {
          console.error(`Error getting charger data: ${response.statusText}`);
          self.sendSocketNotification("CHARGER_DATA_RESULT", { error: response.statusText });
        }
      })
      .catch(function(error) {
        console.error(`Error getting charger data: ${safeZaptecError(error)}`);
        self.sendSocketNotification("CHARGER_DATA_RESULT", { error: safeZaptecError(error) });
      });
  },
});
