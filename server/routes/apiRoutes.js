const express = require("express");
const { sendNotification, sendAdminOtp, verifyOtp, clearAdminOtp } = require("../services/emailService");
const requestStore = require("../services/requestStore");
const mempoolService = require("../services/mempoolService");
const { login, logout, requireAdmin, requireSameOrigin, sessionStatus } = require("../middleware/adminAuth");
const { adminEmailLimit, loginLimit, pendingEmailLimit, recipientEmailLimit } = require("../middleware/rateLimit");
const { createHash, randomBytes } = require("node:crypto");
const { getCollection } = require("../services/mongoDatabase");

const router = express.Router();
const services = new Set(["show", "meet", "fan", "foundation"]);
const paymentMethods = new Set(["bank", "card", "crypto"]);
const notificationStatuses = new Set(["Pending", "Confirmed", "Rejected"]);
const sentNotifications = new Map();
const notificationJobs = new Map();

function normalizeRequest(value) {
  const input = value && typeof value === "object" ? value : {};
  const email = typeof input.email === "string" ? input.email.trim() : "";
  const customerName = typeof input.customerName === "string" ? input.customerName.trim() : "";
  const personName = typeof input.personName === "string" ? input.personName.trim() : "";
  const txReference = typeof input.txReference === "string" ? input.txReference.trim() : "";
  const amount = Number(input.amount);
  const validEmail = email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
  const validReference = typeof input.reference === "string" && /^NB-[A-Z0-9-]{5,24}$/.test(input.reference);
  const validAmount = Number.isFinite(amount) && amount > 0 && amount <= 100000000;
  const validNames = customerName.length > 0 && customerName.length <= 120 && personName.length > 0 && personName.length <= 120;
  if (!validEmail || !validReference || !services.has(input.service) || !paymentMethods.has(input.paymentMethod) || !validAmount || !validNames) {
    return null;
  }

  const walletInput = input.wallet && typeof input.wallet === "object" ? input.wallet : null;
  const wallet = walletInput
    && typeof walletInput.currency === "string"
    && typeof walletInput.network === "string"
    && typeof walletInput.address === "string"
    && walletInput.currency.trim().length > 0
    && walletInput.network.trim().length > 0
    && walletInput.address.trim().length > 0
    && walletInput.currency.length <= 32
    && walletInput.network.length <= 80
    && walletInput.address.length <= 240
    ? { currency: walletInput.currency.trim(), network: walletInput.network.trim(), address: walletInput.address.trim() }
    : null;
  if (input.paymentMethod === "crypto" && (!wallet || !txReference || txReference.length > 240)) return null;

  const details = {};
  const detailKeys = ["date", "city", "guests", "quantity", "note", "message", "amount"];
  if (input.details && typeof input.details === "object" && !Array.isArray(input.details)) {
    detailKeys.forEach((key) => {
      const value = input.details[key];
      if (typeof value === "string" && value.length <= 2000) details[key] = value;
      else if (typeof value === "number" && Number.isFinite(value)) details[key] = value;
    });
  }

  return {
    reference: input.reference,
    customerName,
    email,
    phone: typeof input.phone === "string" ? input.phone.slice(0, 40) : "",
    personId: typeof input.personId === "string" ? input.personId.slice(0, 120) : "",
    personName,
    service: input.service,
    amount,
    paymentMethod: input.paymentMethod,
    txReference: txReference.slice(0, 240),
    wallet,
    details
  };
}

async function notifyOnce(request, status) {
  const cutoff = Date.now() - 24 * 60 * 60 * 1000;
  for (const [key, sentAt] of sentNotifications) {
    if (sentAt <= cutoff) sentNotifications.delete(key);
  }
  const key = `${request.reference}:${status}`;
  const sentAt = sentNotifications.get(key);
  if (sentAt && sentAt > cutoff) return false;
  if (notificationJobs.has(key)) {
    await notificationJobs.get(key);
    return false;
  }

  const job = sendNotification(request, status);
  notificationJobs.set(key, job);
  try {
    await job;
    sentNotifications.set(key, Date.now());
    return true;
  } finally {
    notificationJobs.delete(key);
  }
}

function logEmailFailure(request, status, error) {
  console.error("Fan email notification failed.", {
    reference: request.reference,
    status,
    errorCode: error.code || error.name || "EmailError"
  });
}

async function sendAndRecord(request, status) {
  try {
    await notifyOnce(request, status);
    await requestStore.setEmailStatus(request.reference, status, "Sent");
    return true;
  } catch (error) {
    logEmailFailure(request, status, error);
    await requestStore.setEmailStatus(request.reference, status, "Failed");
    return false;
  }
}

router.get("/admin/session", sessionStatus);
router.post("/admin/login", requireSameOrigin, loginLimit, login);
router.post("/admin/logout", requireSameOrigin, logout);

// OTP verification endpoints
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

router.post("/admin/verify-otp", requireSameOrigin, async (request, response) => {
  const { sessionId, otp } = request.body || {};
  if (!sessionId || !otp) {
    response.status(400).json({ error: "Session ID and OTP are required." });
    return;
  }

  const otpValid = verifyOtp(sessionId, String(otp));
  if (!otpValid) {
    response.status(401).json({ error: "Invalid or expired verification code." });
    return;
  }

  // OTP verified - create session
  let token;
  try {
    token = randomBytes(32).toString("hex");
  } catch (cryptoError) {
    console.error("Token generation error:", cryptoError);
    response.status(500).json({ error: "Failed to generate session token." });
    return;
  }

  try {
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
    const sessions = await getCollection("adminSessions");
    await sessions.insertOne({ _id: hashSessionToken(token), expiresAt });
    const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
    response.set("Set-Cookie", `${COOKIE_NAME}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_TTL_MS / 1000}${secure}`);
    response.json({ authenticated: true });
  } catch (error) {
    console.error("OTP verification error:", error);
    response.status(500).json({ error: "Could not create admin session. Check MongoDB configuration." });
  }
});

router.post("/admin/resend-otp", requireSameOrigin, async (request, response) => {
  const { sessionId } = request.body || {};
  if (!sessionId) {
    response.status(400).json({ error: "Session ID is required." });
    return;
  }

  const adminEmail = process.env.ADMIN_EMAIL || process.env.SMTP_USER;
  if (!adminEmail) {
    response.status(500).json({ error: "Admin email is not configured for OTP resending." });
    return;
  }

  // Verify the session ID is valid format and clear existing OTP
  try {
    clearAdminOtp(sessionId);
    await sendAdminOtp(adminEmail, sessionId);
    response.json({ message: "New verification code sent." });
  } catch (error) {
    console.error("OTP resend error:", error);
    response.status(500).json({ error: "Could not resend verification code. Check SMTP configuration." });
  }
});
router.get("/admin/requests/:reference/export", requireAdmin, async (request, response) => {
  const fanRequest = await requestStore.getRequest(request.params.reference);
  if (!fanRequest) {
    response.status(404).json({ error: "That request could not be found." });
    return;
  }
  const filename = `${request.params.reference.replace(/[^A-Z0-9-]/gi, "_")}-request.json`;
  response.set("Cache-Control", "private, no-store");
  response.attachment(filename).send(JSON.stringify(fanRequest, null, 2));
});
router.get("/admin/requests", requireAdmin, async (request, response) => {
  response.json(await requestStore.getRequests());
});

router.post("/requests", requireSameOrigin, pendingEmailLimit, recipientEmailLimit, async (request, response) => {
  response.set("Cache-Control", "no-store");
  const fanRequest = normalizeRequest(request.body?.request);
  if (!fanRequest) {
    response.status(400).json({ error: "The request details are incomplete or invalid." });
    return;
  }

  // For crypto payments, verify transaction before creating request
  let txStatus = null;
  if (fanRequest.paymentMethod === "crypto" && fanRequest.txReference) {
    const txId = fanRequest.txReference.trim();
    const walletNetwork = fanRequest.wallet?.network || "bitcoin";

    // Check if this transaction ID has already been used by any request
    const existingTxRequest = await requestStore.getRequestByTxReference(txId);
    if (existingTxRequest) {
      // Same reference can be used for updates of the same request
      if (existingTxRequest.reference === fanRequest.reference) {
        // This is an update to the same reference, allow it
      } else {
        response.status(409).json({
          error: "This transaction ID has already been used for another request. Each transaction ID can only be used once."
        });
        return;
      }
    }

    try {
      txStatus = await mempoolService.verifyTransaction(txId, walletNetwork);
      if (!txStatus.found) {
        // Reject fake/random transaction IDs - do not save the request
        response.status(400).json({
          error: "ID was not found. Please copy the original transaction ID from your wallet and try again."
        });
        return;
      }
    } catch (error) {
      console.error("Mempool verification error:", error);
      // If verification fails but format is valid, keep requesting Pending for manual review
      txStatus = { found: true, confirmed: false, confirmations: 0, unverified: true };
    }
  }

  let result;
  try {
    result = await requestStore.createRequest(fanRequest);
  } catch (error) {
    if (error.code === "DUPLICATE_REFERENCE") {
      response.status(409).json({ error: error.message });
      return;
    }
    throw error;
  }
  if (result.request.status !== "Pending") {
    response.status(409).json({ error: "This request reference has already been completed." });
    return;
  }

  // Determine email status: auto-confirm if crypto transaction is confirmed
  let emailStatus = "Pending";
  if (txStatus && txStatus.found && txStatus.confirmed && txStatus.confirmations >= 1) {
    await requestStore.setRequestStatus(fanRequest.reference, "Confirmed");
    emailStatus = "Confirmed";
  }

  // Add transaction verification status for crypto, send appropriate email
  let emailSent;
  if (fanRequest.paymentMethod === "crypto" && fanRequest.txReference) {
    const savedRequest = await requestStore.getRequest(fanRequest.reference);
    emailSent = savedRequest.emailNotifications?.[emailStatus] === "Sent"
      ? true
      : await sendAndRecord(savedRequest, emailStatus);
    response.status(result.created ? 201 : 200).json({
      request: savedRequest,
      emailSent,
      txVerification: {
        found: txStatus.found,
        confirmed: txStatus.confirmed,
        confirmations: txStatus.confirmations,
        network: fanRequest.wallet?.network || "bitcoin"
      }
    });
    return;
  }

  emailSent = result.request.emailNotifications?.[emailStatus] === "Sent"
    ? true
    : await sendAndRecord(result.request, emailStatus);
  const savedRequest = await requestStore.getRequest(fanRequest.reference);
  response.status(result.created ? 201 : 200).json({ request: savedRequest, emailSent });
});

router.post("/admin/requests/:reference/status", requireSameOrigin, requireAdmin, adminEmailLimit, async (request, response) => {
  const status = request.body?.status;
  if (!["Confirmed", "Rejected"].includes(status)) {
    response.status(400).json({ error: "Choose Confirmed or Rejected." });
    return;
  }
  const result = await requestStore.setRequestStatus(request.params.reference, status);
  if (!result.request) {
    response.status(404).json({ error: "That request could not be found." });
    return;
  }
  if (result.conflict) {
    response.status(409).json({ error: "Only pending requests can be confirmed or rejected." });
    return;
  }
  if (result.request.redactedAt) {
    response.json({ request: result.request, emailSent: false, emailSkipped: true });
    return;
  }
  const emailSent = result.request.emailNotifications?.[status] === "Sent"
    ? true
    : await sendAndRecord(result.request, status);
  response.json({ request: await requestStore.getRequest(request.params.reference), emailSent });
});

router.post("/admin/requests/:reference/redact", requireSameOrigin, requireAdmin, async (request, response) => {
  const fanRequest = await requestStore.redactRequest(request.params.reference);
  if (!fanRequest) {
    response.status(404).json({ error: "That request could not be found." });
    return;
  }
  response.json({ request: fanRequest, redacted: true });
});

router.delete("/admin/requests/:reference", requireSameOrigin, requireAdmin, async (request, response) => {
  if (!await requestStore.deleteRequest(request.params.reference)) {
    response.status(404).json({ error: "That request could not be found." });
    return;
  }
  response.json({ deleted: true });
});

router.post("/admin/requests/:reference/email", requireSameOrigin, requireAdmin, adminEmailLimit, async (request, response) => {
  const fanRequest = await requestStore.getRequest(request.params.reference);
  if (!fanRequest) {
    response.status(404).json({ error: "That request could not be found." });
    return;
  }
  if (fanRequest.redactedAt) {
    response.status(409).json({ error: "Personal data for this request was redacted, so its email cannot be retried." });
    return;
  }
  if (!notificationStatuses.has(fanRequest.status)) {
    response.status(409).json({ error: "That request does not have an email status to retry." });
    return;
  }
  if (fanRequest.emailNotifications?.[fanRequest.status] === "Sent") {
    response.status(409).json({ error: "That status email has already been sent." });
    return;
  }
  await requestStore.setEmailStatus(fanRequest.reference, fanRequest.status, "Sending");
  const emailSent = await sendAndRecord(fanRequest, fanRequest.status);
  response.json({ request: await requestStore.getRequest(fanRequest.reference), emailSent });
});

module.exports = router;
