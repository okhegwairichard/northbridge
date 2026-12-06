const { createHash } = require("node:crypto");
const { RateLimiterMongo, RateLimiterRes } = require("rate-limiter-flexible");
const { connectToDatabase, getMongoClient } = require("../services/mongoDatabase");

const limiterOptions = {
  adminApi: { points: 120, duration: 15 * 60, blockDuration: 15 * 60 },
  adminLogin: { points: 5, duration: 15 * 60, blockDuration: 15 * 60 },
  pendingEmailIp: { points: 30, duration: 15 * 60, blockDuration: 15 * 60 },
  recipientEmail: { points: 5, duration: 60 * 60, blockDuration: 60 * 60 },
  adminEmail: { points: 20, duration: 60 * 60, blockDuration: 60 * 60 }
};

let limitersPromise;

async function getLimiters() {
  if (!limitersPromise) {
    limitersPromise = (async () => {
      const [database, client] = await Promise.all([connectToDatabase(), getMongoClient()]);
      const limiters = {};
      await Promise.all(Object.entries(limiterOptions).map(async ([name, options]) => {
        const tableName = `northbridge_rate_limit_${name}`;
        const collection = database.collection(tableName);
        await Promise.all([
          collection.createIndex({ expire: -1 }, { expireAfterSeconds: 0 }),
          collection.createIndex({ key: 1 }, { unique: true })
        ]);
        limiters[name] = new RateLimiterMongo({
          ...options,
          keyPrefix: tableName,
          tableName,
          dbName: database.databaseName,
          storeClient: client,
          disableIndexesCreation: true
        });
      }));
      return limiters;
    })().catch((error) => {
      limitersPromise = null;
      throw error;
    });
  }
  return limitersPromise;
}

function hashKey(value) {
  return createHash("sha256").update(String(value)).digest("hex");
}

function requestIp(request) {
  return request.ip || request.socket.remoteAddress || "unknown";
}

function createRateLimitMiddleware(limiterName, getKey, message, loadLimiters = getLimiters) {
  return async (request, response, next) => {
    try {
      const limiter = (await loadLimiters())[limiterName];
      const result = await limiter.consume(hashKey(getKey(request)));
      response.set("RateLimit-Limit", String(limiter.points));
      response.set("RateLimit-Remaining", String(result.remainingPoints));
      response.set("RateLimit-Reset", String(Math.ceil(result.msBeforeNext / 1000)));
      next();
    } catch (error) {
      if (error instanceof RateLimiterRes) {
        const retryAfter = Math.max(1, Math.ceil(error.msBeforeNext / 1000));
        response.set("Retry-After", String(retryAfter));
        response.set("RateLimit-Limit", String(limiterOptions[limiterName].points));
        response.set("RateLimit-Remaining", "0");
        response.set("RateLimit-Reset", String(retryAfter));
        response.status(429).json({ error: message });
        return;
      }
      next(error);
    }
  };
}

const adminApiLimit = createRateLimitMiddleware(
  "adminApi",
  requestIp,
  "Too many management requests. Please wait before trying again."
);
const loginLimit = createRateLimitMiddleware(
  "adminLogin",
  requestIp,
  "Too many sign-in attempts. Please wait before trying again."
);
const pendingEmailLimit = createRateLimitMiddleware(
  "pendingEmailIp",
  requestIp,
  "Too many requests from this address. Please wait before submitting again."
);
const recipientEmailLimit = createRateLimitMiddleware(
  "recipientEmail",
  (request) => String(request.body?.request?.email || "invalid").trim().toLowerCase(),
  "Too many requests for this email address. Please wait before submitting again."
);
const adminEmailLimit = createRateLimitMiddleware(
  "adminEmail",
  () => "admin",
  "Too many management emails have been sent. Please wait before trying again."
);

module.exports = {
  adminApiLimit,
  adminEmailLimit,
  createRateLimitMiddleware,
  loginLimit,
  pendingEmailLimit,
  recipientEmailLimit
};
