import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { App } from "aws-cdk-lib";
import { Template } from "aws-cdk-lib/assertions";
import { DEPLOY_ROLE, GitHubDeployStack } from "./github";

const ACCOUNT = "111111111111";
const template = Template.fromStack(new GitHubDeployStack(new App(), "Test", {
  env: { account: ACCOUNT, region: "us-east-2" }, repository: "owner/Repo", branch: "master",
}));

test("only the repository's own branch gets in, with a token meant for AWS", () => {
  const [role, ...others] = Object.values(template.findResources("AWS::IAM::Role"));
  const [provider] = Object.keys(template.findResources("AWS::IAM::OIDCProvider"));
  assert.equal(others.length, 0);
  assert.deepEqual(role.Properties.AssumeRolePolicyDocument.Statement, [{
    Effect: "Allow",
    Action: "sts:AssumeRoleWithWebIdentity",
    Principal: { Federated: { Ref: provider } },
    Condition: { StringEquals: {
      "token.actions.githubusercontent.com:aud": "sts.amazonaws.com",
      "token.actions.githubusercontent.com:sub": "repo:owner/Repo:ref:refs/heads/master",
    } },
  }]);
});

test("the role may only become the two roles a CDK deploy uses", () => {
  const role = (name: string) =>
    ({ "Fn::Join": ["", ["arn:", { Ref: "AWS::Partition" }, `:iam::${ACCOUNT}:role/cdk-hnb659fds-${name}-role-${ACCOUNT}-us-east-2`]] });
  const statements = Object.values(template.findResources("AWS::IAM::Policy")).flatMap((policy) => policy.Properties.PolicyDocument.Statement);
  assert.deepEqual(statements, [{ Effect: "Allow", Action: "sts:AssumeRole", Resource: [role("deploy"), role("file-publishing")] }]);
  template.hasResourceProperties("AWS::IAM::Role", { RoleName: DEPLOY_ROLE });
});

test("the workflow asks for this role, in the account and Region of cdk.json", () => {
  const workflow = readFileSync(new URL("../.github/workflows/deploy-website.yml", import.meta.url), "utf8")
    .split("\n").map((line) => line.trim());
  const { account, region } = JSON.parse(readFileSync(new URL("./cdk.json", import.meta.url), "utf8")).context;
  assert.ok(workflow.includes(`role-to-assume: arn:aws:iam::${account}:role/${DEPLOY_ROLE}`));
  assert.ok(workflow.includes(`aws-region: ${region}`));
});
