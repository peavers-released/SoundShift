import assert from "node:assert/strict";
import { test } from "node:test";
import { type ACMClient, ConflictException, ResourceInUseException, ResourceNotFoundException } from "@aws-sdk/client-acm";
import type { CdkCustomResourceEvent, CdkCustomResourceIsCompleteEvent } from "aws-lambda";
import { isComplete, onEvent } from "./certificateHandler";

const ARN = "arn:aws:acm:us-east-1:111111111111:certificate/old";
const NEW = "arn:aws:acm:us-east-1:111111111111:certificate/new";

/** An ACM that gives one answer, and what it was asked. */
function acm(answer: object | Error) {
  const asked: { name: string; input: Record<string, unknown> }[] = [];
  const send = async (command: { constructor: { name: string }; input: Record<string, unknown> }) => {
    asked.push({ name: command.constructor.name, input: command.input });
    if (answer instanceof Error) throw answer;
    return answer;
  };
  return { asked, client: { send } as unknown as ACMClient };
}
const event = (RequestType: string, more: object = {}) =>
  ({ RequestType, RequestId: "r1", PhysicalResourceId: ARN, ResourceProperties: { Domain: "soundshift.forloop.space" }, ...more }) as unknown as
    CdkCustomResourceEvent & CdkCustomResourceIsCompleteEvent;
const failure = { $metadata: {}, message: "" };

test("a create requests a certificate proven by DNS, the same one if it runs twice", async () => {
  const { client, asked } = acm({ CertificateArn: NEW });
  assert.deepEqual(await onEvent(event("Create"), null, client), { PhysicalResourceId: NEW });
  await onEvent(event("Create"), null, client);
  const { IdempotencyToken, ...input } = asked[0].input;
  assert.deepEqual(input, { DomainName: "soundshift.forloop.space", ValidationMethod: "DNS" });
  assert.match(String(IdempotencyToken), /^\w{32}$/);
  assert.equal(asked[1].input.IdempotencyToken, IdempotencyToken);
});

test("an update requests a new one only when the domain changes", async () => {
  const { client, asked } = acm({ CertificateArn: NEW });
  const same = await onEvent(event("Update", { OldResourceProperties: { Domain: "soundshift.forloop.space" } }), null, client);
  assert.deepEqual([same.PhysicalResourceId, asked.length], [ARN, 0]);
  const moved = await onEvent(event("Update", { OldResourceProperties: { Domain: "old.space" } }), null, client);
  assert.deepEqual([moved.PhysicalResourceId, asked.length], [NEW, 1]);
});

test("it waits while the DNS record is missing, then answers with the record", async (t) => {
  const log = t.mock.method(console, "log", () => {});
  const DomainValidationOptions = [{ ResourceRecord: { Name: "_a.soundshift.forloop.space.", Type: "CNAME", Value: "_b.acm-validations.aws." } }];
  const at = (Status: string) => isComplete(event("Create"), null, acm({ Certificate: { Status, DomainValidationOptions } }).client);
  assert.deepEqual(await at("PENDING_VALIDATION"), { IsComplete: false });
  assert.match(String(log.mock.calls[0].arguments[0]), /_a\.soundshift\.forloop\.space\. CNAME _b\.acm-validations\.aws\./);
  assert.deepEqual(await at("ISSUED"), {
    IsComplete: true, Data: { ValidationName: "_a.soundshift.forloop.space.", ValidationValue: "_b.acm-validations.aws." },
  });
});

test("a certificate ACM refuses fails the deploy at once", async () => {
  const { client } = acm({ Certificate: { Status: "FAILED", FailureReason: "CAA_ERROR" } });
  await assert.rejects(isComplete(event("Create"), null, client), /FAILED: CAA_ERROR/);
});

test("a delete keeps trying while CloudFront holds the certificate", async () => {
  const gone = (answer: object | Error) => isComplete(event("Delete"), null, acm(answer).client);
  assert.deepEqual(await gone(new ResourceInUseException(failure)), { IsComplete: false });
  assert.deepEqual(await gone(new ConflictException(failure)), { IsComplete: false });
  assert.deepEqual(await gone({}), { IsComplete: true });
  assert.deepEqual(await gone(new ResourceNotFoundException(failure)), { IsComplete: true });
  await assert.rejects(gone(new Error("AccessDenied")), /AccessDenied/);
});

test("a delete after a create that got no certificate has nothing to do", async () => {
  const { client, asked } = acm({});
  assert.deepEqual(await isComplete(event("Delete", { PhysicalResourceId: "r1" }), null, client), { IsComplete: true });
  assert.equal(asked.length, 0);
});
