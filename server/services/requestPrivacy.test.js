const assert = require("node:assert/strict");
const test = require("node:test");
const { redactRequestData, requestExpiry } = require("./requestPrivacy");

test("request retention is 12 calendar months and clamps month-end dates", () => {
  assert.equal(
    requestExpiry("2024-02-29T12:30:00.000Z").toISOString(),
    "2025-02-28T12:30:00.000Z"
  );
  assert.equal(
    requestExpiry("2025-01-31T12:30:00.000Z").toISOString(),
    "2026-01-31T12:30:00.000Z"
  );
  assert.equal(
    requestExpiry(null, new Date("2025-06-15T00:00:00.000Z")).toISOString(),
    "2026-06-15T00:00:00.000Z"
  );
});

test("redaction removes fan contact and transaction fields while retaining the request record", () => {
  const redacted = redactRequestData({
    reference: "NB-ABC123",
    customerName: "Fan Name",
    email: "fan@example.test",
    phone: "555-0100",
    txReference: "transaction-secret",
    wallet: { address: "private-payment-destination" },
    details: { note: "personal details" },
    status: "Confirmed",
    amount: 100
  }, "2026-01-01T00:00:00.000Z");

  assert.deepEqual(redacted, {
    reference: "NB-ABC123",
    status: "Confirmed",
    amount: 100,
    redactedAt: "2026-01-01T00:00:00.000Z"
  });
});
