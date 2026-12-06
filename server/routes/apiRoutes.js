const express = require("express");
const { sendNotification } = require("../services/emailService");
const requestStore = require("../services/requestStore");
const { login, logout, requireAdmin, requireSameOrigin, sessionStatus } = require("../middleware/adminAuth");
const { adminEmailLimit, loginLimit, pendingEmailLimit, recipientEmailLimit } = require("../middleware/rateLimit");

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

  const emailSent = result.request.emailNotifications?.Pending === "Sent"
    ? true
    : await sendAndRecord(result.request, "Pending");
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
