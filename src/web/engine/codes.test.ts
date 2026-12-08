import test from "node:test";
import assert from "node:assert/strict";
import {
  CODE_ALPHABET,
  OG_CODE_THRESHOLD,
  generateUniqueCardCode,
  getCodeLengthForDropCount,
  isOgCode,
} from "./codes";

test("CODE_ALPHABET has 32 unique characters and excludes 0, O, 1, I, L", () => {
  assert.equal(CODE_ALPHABET.length, 32);
  assert.equal(new Set(CODE_ALPHABET.split("")).size, 32);
  assert.equal(/[0O1ILil]/.test(CODE_ALPHABET), false);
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
    assert.equal(/[0O1ILil]/.test(code), false);
    assert.notEqual(code[0], "-");
    assert.notEqual(code[code.length - 1], "-");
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
