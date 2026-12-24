import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { DEPLOY_ROLE } from "./stack";

test("the workflow asks for this role, in the account and Region of cdk.json", () => {
  const workflow = readFileSync(new URL("../.github/workflows/deploy-website.yml", import.meta.url), "utf8")
    .split("\n").map((line) => line.trim());
  const { account, region } = JSON.parse(readFileSync(new URL("./cdk.json", import.meta.url), "utf8")).context;
  assert.ok(workflow.includes(`role-to-assume: arn:aws:iam::${account}:role/${DEPLOY_ROLE}`));
  assert.ok(workflow.includes(`aws-region: ${region}`));
});
