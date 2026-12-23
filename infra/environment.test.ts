import assert from "node:assert/strict";
import { test } from "node:test";
import { NO_ACCOUNT, targetAccount } from "./environment";

const OURS = "111111111111";
const OTHER = "222222222222";

test("deploys only to the account cdk.json names", () => {
  assert.equal(targetAccount(OURS, OURS), OURS);
  assert.equal(targetAccount(OURS, undefined), OURS);
  assert.throws(() => targetAccount(OURS, OTHER), /Signed in to AWS account 222222222222/);
});

test("without an account it builds, but for one that doesn't exist, whoever is signed in", () => {
  assert.equal(targetAccount("", undefined), NO_ACCOUNT);
  assert.equal(targetAccount("", OTHER), NO_ACCOUNT);
});

test("a number that lost its quotes or a digit is caught", () => {
  assert.throws(() => targetAccount("11111111111", undefined), /12 digits/);
});
