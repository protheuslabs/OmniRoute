import test from "node:test";
import assert from "node:assert/strict";

test("required encryption rejects missing keys and invalid envelopes", async () => {
  const previousKey = process.env.STORAGE_ENCRYPTION_KEY;
  const previousMode = process.env.OMNIROUTE_REQUIRE_ENCRYPTION;
  const previousTest = process.env.NODE_ENV;
  try {
    process.env.NODE_ENV = "test";
    process.env.OMNIROUTE_REQUIRE_ENCRYPTION = "1";
    delete process.env.STORAGE_ENCRYPTION_KEY;
    const encryption = await import("../../src/lib/db/encryption.ts");
    assert.throws(() => encryption.isEncryptionEnabled(), /encryption is required/);
    assert.throws(() => encryption.encrypt("secret"), /encryption is required/);
    assert.throws(() => encryption.encryptConnectionFields({ apiKey: "secret" }), /encryption is required/);
    process.env.STORAGE_ENCRYPTION_KEY = "disposable-test-key";
    const ciphertext = encryption.encrypt("secret");
    assert.match(ciphertext as string, /^enc:v1:/);
    assert.equal(encryption.decrypt(ciphertext), "secret");
    assert.equal(encryption.encrypt(ciphertext), ciphertext);
    assert.throws(() => encryption.encrypt("enc:v1:invalid"), /cannot be authenticated/);
  } finally {
    for (const [name, value] of Object.entries({
      STORAGE_ENCRYPTION_KEY: previousKey,
      OMNIROUTE_REQUIRE_ENCRYPTION: previousMode,
      NODE_ENV: previousTest,
    })) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
});
