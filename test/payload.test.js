const assert = require("assert").strict;
const EventEmitter = require("events");
const registerPayload = require("../nodes/payload/payload");

function createPayloadNode(sendMessage, config = {}) {
  const output = [];
  const errors = [];
  const statuses = [];
  const warnings = [];
  let PayloadNode;

  registerPayload({
    nodes: {
      createNode(node) {
        const events = new EventEmitter();
        node.on = events.on.bind(events);
        node.listeners = events.listeners.bind(events);
        node.send = (msg) => output.push(msg);
        node.error = (error, msg) => errors.push({ error, msg });
        node.status = (status) => statuses.push(status);
        node.warn = (warning) => warnings.push(warning);
      },
      getNode() {
        return {
          register() {},
          getTelegramBot() {
            return { sendMessage };
          }
        };
      },
      registerType(type, constructor) {
        assert.equal(type, "telegrambot-payload");
        PayloadNode = constructor;
      }
    }
  });

  const node = new PayloadNode({ bot: "test-bot", chatId: "1234", ...config });
  const [input] = node.listeners("input");
  return { input, output, errors, statuses, warnings };
}

async function checkSuccess(config, msg) {
  const response = { message_id: 42 };
  const node = createPayloadNode((...args) => {
    assert.deepEqual(args, [1234, "Hello", { parse_mode: "Markdown" }]);
    return Promise.resolve(response);
  }, config);

  await node.input(msg);

  assert.equal(node.output.length, 1);
  assert.equal(node.output[0], msg);
  assert.equal(msg.payload, response);
  assert.equal(msg._msgid, "test-message");
  assert.equal(node.errors.length, 0);
  assert.equal(node.warnings.length, 0);
}

async function checkFailure(sendMessage) {
  const node = createPayloadNode(sendMessage);
  const msg = {
    _msgid: "test-message",
    method: "sendMessage",
    payload: { text: "Hello" }
  };

  await node.input(msg);

  assert.equal(node.output.length, 0);
  assert.equal(node.errors.length, 1);
  assert.equal(node.errors[0].msg, msg);
  assert.equal(node.errors[0].msg._msgid, "test-message");
  assert.equal(node.errors[0].error, "Telegram payload send failed");
  assert.equal(node.warnings.length, 0);
  assert.deepEqual(node.statuses[node.statuses.length - 1], {
    fill: "red",
    shape: "ring",
    text: "Telegram payload send failed"
  });
}

async function run() {
  const payload = { text: "Hello", parse_mode: "Markdown" };
  await checkSuccess({}, { _msgid: "test-message", method: "sendMessage", payload: { ...payload } });
  await checkSuccess({ sendMethod: "sendMessage", payload }, { _msgid: "test-message" });
  const rawError = new Error("Sensitive provider response");
  await checkFailure(() => Promise.reject(rawError));
  await checkFailure(() => { throw rawError; });
  console.log("Passed: dynamic and static sends, rejected send, and synchronous send failure");
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
