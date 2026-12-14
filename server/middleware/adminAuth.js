const { createHash, randomBytes, timingSafeEqual } = require("node:crypto");
const { getCollection } = require("../services/mongoDatabase");
const { sendAdminOtp, verifyOtp, clearAdminOtp } = require("../services/emailService");

const COOKIE_NAME = "northbridge_admin_session";
const SESSION_TTL_MS = 8 * 60 * 60 * 1000;

function getSessionToken(request) {
  const cookies = String(request.headers.cookie || "").split(";");
  const cookie = cookies.map((part) => part.trim()).find((part) => part.startsWith(`${COOKIE_NAME}=`));
  if (!cookie) return null;

  const token = cookie.slice(COOKIE_NAME.length + 1);
  return /^[a-f0-9]{64}$/.test(token) ? token : null;
}

function hashSessionToken(token) {
  return createHash("sha256").update(token).digest("hex");
}

async function readSession(request) {
  const token = getSessionToken(request);
  if (!token) return null;
  try {
    const sessions = await getCollection("adminSessions");
    const sessionId = hashSessionToken(token);
    const session = await sessions.findOne(
      { _id: sessionId, expiresAt: { $gt: new Date() } },
      { projection: { _id: 1 } }
    );
    return session ? sessionId : null;
  } catch (error) {
    console.error("Session read error:", error);
    return null;
  }
}

function requireSameOrigin(request, response, next) {
  const origin = request.get("origin");
  if (!origin) {
    response.status(403).json({ error: "This action must come from the management site." });
    return;
  }
  try {
    if (new URL(origin).host !== request.get("host")) {
      response.status(403).json({ error: "Cross-site requests are not allowed." });
      return;
    }
  } catch {
    response.status(403).json({ error: "Invalid request origin." });
    return;
  }
  next();
}

async function requireAdmin(request, response, next) {
  const sessionId = await readSession(request);
  if (!sessionId) {
    response.status(401).json({ error: "Sign in to management before performing this action." });
    return;
  }
  request.adminSession = sessionId;
  next();
}

async function sessionStatus(request, response) {
  response.json({ authenticated: Boolean(await readSession(request)) });
}

async function login(request, response) {
  const password = String(process.env.ADMIN_PASSWORD || "");
  if (!password) {
    response.status(503).json({ error: "Admin sign-in is not configured. Set ADMIN_PASSWORD in the server .env file." });
    return;
  }

  const candidate = Buffer.from(String(request.body?.password || ""));
  const expected = Buffer.from(password);
  if (candidate.length !== expected.length || !timingSafeEqual(candidate, expected)) {
    response.status(401).json({ error: "That admin password is not correct." });
    return;
  }

  // Check if admin email is configured for OTP
  const adminEmail = process.env.ADMIN_EMAIL || process.env.SMTP_USER;
  if (adminEmail) {
    // Password correct - send OTP to admin email
    const sessionId = randomBytes(32).toString("hex");
    try {
      await sendAdminOtp(adminEmail, sessionId);
      response.json({ otpSent: true, sessionId });
    } catch (emailError) {
      console.error("Failed to send OTP email:", emailError);
      response.status(500).json({ error: "Could not send verification code. Check SMTP configuration." });
    }
    return;
  }

  // No admin email configured - OTP required in production, direct login only in development
  if (process.env.NODE_ENV === "production") {
    response.status(503).json({ error: "Admin sign-in is not configured. Set ADMIN_EMAIL in the server .env file." });
    return;
  }

  // Development fallback: direct login without OTP (legacy behavior)
  const token = randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  const sessions = await getCollection("adminSessions");
  await sessions.insertOne({ _id: hashSessionToken(token), expiresAt });
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  response.set("Set-Cookie", `${COOKIE_NAME}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_TTL_MS / 1000}${secure}`);
  response.json({ authenticated: true });
}

async function logout(request, response) {
  const token = getSessionToken(request);
  if (token) {
    const sessions = await getCollection("adminSessions");
    await sessions.deleteOne({ _id: hashSessionToken(token) });
  }
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  response.set("Set-Cookie", `${COOKIE_NAME}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${secure}`);
  response.status(204).end();
}

module.exports = { login, logout, requireAdmin, requireSameOrigin, sessionStatus };
