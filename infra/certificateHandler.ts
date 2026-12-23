import { createHash } from "node:crypto";
import {
  ACMClient, ConflictException, DeleteCertificateCommand, DescribeCertificateCommand, RequestCertificateCommand,
  ResourceInUseException, ResourceNotFoundException,
} from "@aws-sdk/client-acm";
import type { CdkCustomResourceEvent, CdkCustomResourceIsCompleteEvent } from "aws-lambda";

/** The only Region CloudFront takes certificates from. */
export const REGION = "us-east-1";

type Acm = Pick<ACMClient, "send">;
const acm = new ACMClient({ region: REGION });

/** Asks for a certificate. A new domain gets a new one, and CloudFormation then deletes the old. */
export async function onEvent(event: CdkCustomResourceEvent, _context?: unknown, client: Acm = acm) {
  if (event.RequestType === "Delete") return { PhysicalResourceId: event.PhysicalResourceId };
  const domain: string = event.ResourceProperties.Domain;
  if (event.RequestType === "Update" && event.OldResourceProperties.Domain === domain) {
    return { PhysicalResourceId: event.PhysicalResourceId };
  }
  const { CertificateArn } = await client.send(new RequestCertificateCommand({
    DomainName: domain,
    ValidationMethod: "DNS",
    // Lambda may run this twice for one request; ACM then answers with the same certificate.
    IdempotencyToken: createHash("sha256").update(event.RequestId).digest("hex").slice(0, 32),
  }));
  return { PhysicalResourceId: CertificateArn };
}

/** Called every 30 seconds until the certificate is issued or, on a delete, gone. */
export async function isComplete(event: CdkCustomResourceIsCompleteEvent, _context?: unknown, client: Acm = acm) {
  const CertificateArn = event.PhysicalResourceId;
  if (event.RequestType === "Delete") return { IsComplete: await deleted(client, CertificateArn) };

  const { Certificate } = await client.send(new DescribeCertificateCommand({ CertificateArn }));
  const status = Certificate?.Status;
  const record = Certificate?.DomainValidationOptions?.[0]?.ResourceRecord;
  if (status === "ISSUED") {
    return { IsComplete: true, Data: { ValidationName: record?.Name ?? "", ValidationValue: record?.Value ?? "" } };
  }
  if (status && status !== "PENDING_VALIDATION") {
    throw new Error(`The certificate is ${status}${Certificate?.FailureReason ? `: ${Certificate.FailureReason}` : ""}.`);
  }
  if (record) console.log(`Waiting for this DNS record: ${record.Name} ${record.Type} ${record.Value}`);
  return { IsComplete: false };
}

/** CloudFront holds on to a certificate for a while after letting go of it. */
async function deleted(client: Acm, CertificateArn: string | undefined): Promise<boolean> {
  // A create that failed before there was a certificate.
  if (!CertificateArn?.startsWith("arn:")) return true;
  try {
    await client.send(new DeleteCertificateCommand({ CertificateArn }));
    return true;
  } catch (err) {
    if (err instanceof ResourceNotFoundException) return true;
    if (err instanceof ResourceInUseException || err instanceof ConflictException) return false;
    throw err;
  }
}
