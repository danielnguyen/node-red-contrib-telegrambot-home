const assert = require("assert").strict;
const EventEmitter = require("events");
const fs = require("fs");
const vm = require("vm");

const source = fs.readFileSync(require.resolve("../nodes/bot-config/bot-config"), "utf8");

async function checkPollingError(message, activePolling, shouldStop) {
  const token = "123456:synthetic-test-credential";
  const warnings = [];
  const statuses = [];
  let stopCalls = 0;
  let BotConfigNode;
  class MockTelegramBot extends EventEmitter {
    constructor(value) {
      super();
      assert.equal(value, token);
      this._polling = activePolling;
    }
    stopPolling() {
      stopCalls++;
      return Promise.resolve();
    }
  }
  const module = { exports: {} };
  vm.runInNewContext(source, {
    module,
    require(name) {
      assert.equal(name, "node-telegram-bot-api");
      return MockTelegramBot;
    }
  });
  module.exports({ nodes: {
    createNode(node) {
      node.credentials = { token };
      node.on = () => {};
      node.warn = (warning) => warnings.push(warning);
    },
    registerType(type, constructor) {
      assert.equal(type, "telegrambot-config");
      BotConfigNode = constructor;
    }
  }});
  const node = new BotConfigNode({});
  node.register({ status: (status) => statuses.push(status) });
  const bot = node.getTelegramBot();
  bot.emit("polling_error", new Error(message));
  await Promise.resolve();

  assert.ok(!JSON.stringify({ warnings, statuses }).includes(token), "credential leaked in diagnostic output");
  assert.equal(stopCalls, shouldStop && activePolling ? 1 : 0);
  if (shouldStop) {
    assert.equal(node.status, "disconnected");
    assert.equal(node.telegramBot, null);
    assert.equal(statuses.length, 1);
    assert.equal(statuses[0].fill, "red");
    assert.match(statuses[0].text, /bot token is valid/);
    assert.ok(warnings.includes("Bot stopped: ETELEGRAM: 401 Unauthorized"));
  } else {
    assert.equal(node.status, "connected");
    assert.equal(node.telegramBot, bot);
    assert.equal(statuses.length, 0);
    assert.ok(warnings.includes("Timeout connecting to server. Trying again."));
  }
}

async function run() {
  await checkPollingError("ETELEGRAM: 401 Unauthorized", true, true);
  await checkPollingError("ETELEGRAM: 401 Unauthorized", false, true);
  await checkPollingError("EFATAL: connect ETIMEDOUT", true, false);
  console.log("Passed: credential-free 401 status/warnings with and without active polling, and unchanged timeout retry");
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
