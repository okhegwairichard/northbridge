const assert = require("node:assert/strict");
const test = require("node:test");
const { RateLimiterRes } = require("rate-limiter-flexible");
const { createRateLimitMiddleware } = require("./rateLimit");

function createResponse() {
  return {
    headers: {},
    statusCode: 200,
    body: null,
    set(name, value) {
      this.headers[name] = value;
      return this;
    },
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

test("rate limit middleware hashes keys and continues when an action is allowed", async () => {
  const response = createResponse();
  let consumedKey;
  let nextCalled = false;
  const middleware = createRateLimitMiddleware(
    "adminLogin",
    (request) => request.email,
    "Too many sign-in attempts.",
    async () => ({
      adminLogin: {
        points: 5,
        consume: async (key) => {
          consumedKey = key;
          return { remainingPoints: 4, msBeforeNext: 15000 };
        }
      }
    })
  );

  await middleware({ email: "private@example.test" }, response, () => {
    nextCalled = true;
  });

  assert.equal(nextCalled, true);
  assert.match(consumedKey, /^[a-f0-9]{64}$/);
  assert.notEqual(consumedKey, "private@example.test");
  assert.equal(response.headers["RateLimit-Limit"], "5");
  assert.equal(response.headers["RateLimit-Remaining"], "4");
});

test("rate limit middleware returns a retry delay when shared storage rejects a request", async () => {
  const response = createResponse();
  let nextCalled = false;
  const middleware = createRateLimitMiddleware(
    "adminLogin",
    (request) => request.ip,
    "Too many sign-in attempts.",
    async () => ({
      adminLogin: {
        points: 5,
        consume: async () => {
          throw new RateLimiterRes(0, 12000, 6);
        }
      }
    })
  );

  await middleware({ ip: "192.0.2.1" }, response, () => {
    nextCalled = true;
  });

  assert.equal(nextCalled, false);
  assert.equal(response.statusCode, 429);
  assert.equal(response.headers["Retry-After"], "12");
  assert.equal(response.headers["RateLimit-Limit"], "5");
  assert.deepEqual(response.body, { error: "Too many sign-in attempts." });
});

test("rate limit middleware forwards storage failures instead of allowing the request", async () => {
  const response = createResponse();
  const storageError = new Error("MongoDB unavailable");
  let receivedError;
  const middleware = createRateLimitMiddleware(
    "adminLogin",
    (request) => request.ip,
    "Too many sign-in attempts.",
    async () => {
      throw storageError;
    }
  );

  await middleware({ ip: "192.0.2.1" }, response, (error) => {
    receivedError = error;
  });

  assert.equal(receivedError, storageError);
  assert.equal(response.statusCode, 200);
});
