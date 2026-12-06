const assert = require("node:assert/strict");
const test = require("node:test");

test("admin sessions survive module reload, expire, and are revoked on logout", async (context) => {
  const sessions = new Map();
  const mongoDatabasePath = require.resolve("../services/mongoDatabase");
  const authPath = require.resolve("./adminAuth");
  const originalDatabaseModule = require.cache[mongoDatabasePath];
  const originalAuthModule = require.cache[authPath];
  const originalPassword = process.env.ADMIN_PASSWORD;

  require.cache[mongoDatabasePath] = {
    id: mongoDatabasePath,
    filename: mongoDatabasePath,
    loaded: true,
    exports: {
      getCollection: async (name) => {
        assert.equal(name, "adminSessions");
        return {
          insertOne: async (session) => sessions.set(session._id, session),
          findOne: async ({ _id, expiresAt }) => {
            const session = sessions.get(_id);
            return session && session.expiresAt > expiresAt.$gt ? { _id } : null;
          },
          deleteOne: async ({ _id }) => ({ deletedCount: Number(sessions.delete(_id)) })
        };
      }
    }
  };
  delete require.cache[authPath];
  process.env.ADMIN_PASSWORD = "test-admin-password";

  context.after(() => {
    if (originalDatabaseModule) require.cache[mongoDatabasePath] = originalDatabaseModule;
    else delete require.cache[mongoDatabasePath];
    if (originalAuthModule) require.cache[authPath] = originalAuthModule;
    else delete require.cache[authPath];
    if (originalPassword === undefined) delete process.env.ADMIN_PASSWORD;
    else process.env.ADMIN_PASSWORD = originalPassword;
  });

  const auth = require("./adminAuth");
  const loginResponse = createResponse();
  await auth.login({ body: { password: "test-admin-password" } }, loginResponse);
  const cookie = loginResponse.headers["Set-Cookie"].split(";")[0];
  const token = cookie.slice(cookie.indexOf("=") + 1);
  assert.match(token, /^[a-f0-9]{64}$/);
  assert.equal(sessions.size, 1);
  assert.equal(sessions.has(token), false);

  delete require.cache[authPath];
  const restartedAuth = require("./adminAuth");
  const sessionRequest = { headers: { cookie } };
  const statusResponse = createResponse();
  await restartedAuth.sessionStatus(sessionRequest, statusResponse);
  assert.deepEqual(statusResponse.body, { authenticated: true });

  const savedSession = [...sessions.values()][0];
  savedSession.expiresAt = new Date(Date.now() - 1000);
  const expiredResponse = createResponse();
  await restartedAuth.sessionStatus(sessionRequest, expiredResponse);
  assert.deepEqual(expiredResponse.body, { authenticated: false });

  const logoutResponse = createResponse();
  await restartedAuth.logout(sessionRequest, logoutResponse);
  assert.equal(logoutResponse.statusCode, 204);
  assert.equal(sessions.size, 0);
});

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
    },
    end() {
      return this;
    }
  };
}
