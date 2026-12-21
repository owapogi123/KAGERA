import test from "node:test";
import assert from "node:assert/strict";
import {
  CODE_ALPHABET,
  OG_CODE_THRESHOLD,
  generateUniqueCardCode,
  getCodeLengthForDropCount,
  isOgCode,
} from "./codes";

test("CODE_ALPHABET has 31 unique alphanumeric characters and excludes 0, O, 1, I, L, and -", () => {
  assert.equal(CODE_ALPHABET.length, 31);
  assert.equal(new Set(CODE_ALPHABET.split("")).size, 31);
  assert.equal(/[0O1ILil-]/.test(CODE_ALPHABET), false);
  assert.equal(/^[a-z0-9]+$/.test(CODE_ALPHABET), true);
});

test("code length starts at 3 for OG drops and scales automatically to 4+ characters", () => {
  assert.equal(getCodeLengthForDropCount(0), 3);
  assert.equal(getCodeLengthForDropCount(OG_CODE_THRESHOLD - 1), 3);
  assert.equal(getCodeLengthForDropCount(OG_CODE_THRESHOLD), 4);
  assert.equal(getCodeLengthForDropCount(1000), 5);
  assert.equal(getCodeLengthForDropCount(25000), 6);
});

test("generateUniqueCardCode produces unique non-confusing codes and honors OG status", () => {
  const existing = new Set<string>();
  for (let i = 0; i < 30; i++) {
    const code = generateUniqueCardCode(existing, i);
    assert.equal(existing.has(code), false);
    assert.equal(/[0O1ILil-]/.test(code), false);
    assert.equal(/^[a-z0-9]+$/.test(code), true);
    if (i < OG_CODE_THRESHOLD) {
      assert.equal(code.length, 3);
      assert.equal(isOgCode(code), true);
    } else {
      assert.equal(code.length, 4);
      assert.equal(isOgCode(code), false);
    }
    existing.add(code);
  }
});
