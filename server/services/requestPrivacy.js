const RETENTION_MONTHS = 12;

function requestExpiry(createdAt, fallbackDate = new Date()) {
  const hasValidInput = createdAt instanceof Date
    || (typeof createdAt === "string" && createdAt.trim().length > 0);
  const parsedDate = hasValidInput ? new Date(createdAt) : new Date(NaN);
  const date = Number.isNaN(parsedDate.getTime()) ? new Date(fallbackDate) : parsedDate;
  const expiry = new Date(date);
  const originalDay = expiry.getUTCDate();
  expiry.setUTCDate(1);
  expiry.setUTCMonth(expiry.getUTCMonth() + RETENTION_MONTHS);
  const lastDay = new Date(Date.UTC(expiry.getUTCFullYear(), expiry.getUTCMonth() + 1, 0)).getUTCDate();
  expiry.setUTCDate(Math.min(originalDay, lastDay));
  return expiry;
}

function redactRequestData(request, redactedAt = new Date().toISOString()) {
  const {
    customerName,
    email,
    phone,
    txReference,
    wallet,
    details,
    ...remaining
  } = request;
  return { ...remaining, redactedAt };
}

module.exports = { redactRequestData, requestExpiry };
