const assert = require("node:assert/strict");
const test = require("node:test");
const { initialTalent } = require("../../public/data");
const { normalizeTalent, normalizeWallet } = require("./catalogStore");

test("catalog validates imported talent while retaining supported fields", () => {
  const profile = normalizeTalent({
    ...initialTalent[0],
    prices: { show: "30000", meet: 600, fan: -1, foundation: 20 },
    imagePublicId: "northbridge/artist-portraits/123e4567-e89b-12d3-a456-426614174000"
  });

  assert.equal(profile.id, "nia-sol");
  assert.equal(profile.prices.show, 30000);
  assert.equal(profile.prices.meet, 600);
  assert.equal(profile.prices.fan, undefined);
  assert.equal(profile.prices.foundation, undefined);
  assert.equal(profile.imagePublicId, "northbridge/artist-portraits/123e4567-e89b-12d3-a456-426614174000");
  assert.equal(normalizeTalent({ ...initialTalent[0], image: "data:image/jpeg;base64,abc" }), null);
});

test("catalog rejects incomplete or invalid public wallet records", () => {
  assert.deepEqual(normalizeWallet({
    id: "wallet-1",
    currency: "USDC",
    network: "Ethereum",
    address: "0x1234"
  }), {
    id: "wallet-1",
    currency: "USDC",
    network: "Ethereum",
    address: "0x1234"
  });
  assert.equal(normalizeWallet({ id: "wallet-1", currency: "", network: "Ethereum", address: "0x1234" }), null);
});
