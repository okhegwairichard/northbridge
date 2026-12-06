const assert = require("node:assert/strict");
const test = require("node:test");
const { createHealthController } = require("./healthController");

test("readiness check reports success when MongoDB responds", async () => {
  let pinged = false;
  const response = createResponse();
  const check = createHealthController(async () => {
    pinged = true;
  });

  await check({}, response);

  assert.equal(pinged, true);
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.body, { status: "ok" });
});

test("readiness check returns a generic unavailable response when MongoDB fails", async (context) => {
  const response = createResponse();
  const messages = [];
  const originalError = console.error;
  console.error = (...values) => messages.push(values);
  context.after(() => {
    console.error = originalError;
  });
  const check = createHealthController(async () => {
    const error = new Error("private connection details");
    error.name = "MongoNetworkError";
    throw error;
  });

  await check({}, response);

  assert.equal(response.statusCode, 503);
  assert.deepEqual(response.body, { status: "unavailable" });
  assert.deepEqual(messages, [["Readiness check failed:", "MongoNetworkError"]]);
});

function createResponse() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    }
  };
}
