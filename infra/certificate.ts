import { fileURLToPath } from "node:url";
import { CustomResource, Duration, RemovalPolicy, Stack } from "aws-cdk-lib";
import * as acm from "aws-cdk-lib/aws-certificatemanager";
import { PolicyStatement } from "aws-cdk-lib/aws-iam";
import * as lambda from "aws-cdk-lib/aws-lambda";
import { NodejsFunction } from "aws-cdk-lib/aws-lambda-nodejs";
import * as logs from "aws-cdk-lib/aws-logs";
import { Provider } from "aws-cdk-lib/custom-resources";
import { Construct } from "constructs";
import { REGION } from "./certificateHandler";

/**
 * A certificate for CloudFront, which only takes them from us-east-1. An AWS project can't have a
 * stack there, but may use ACM there, so a Lambda in the project's own Region asks for it.
 *
 * The deploy waits, for just under an hour, until the record that proves the domain is ours is in DNS.
 * ACM renews the certificate for as long as the record stays there.
 */
export class CloudFrontCertificate extends Construct {
  readonly certificate: acm.ICertificate;
  readonly validationName: string;
  readonly validationValue: string;

  constructor(scope: Construct, id: string, { domain }: { domain: string }) {
    super(scope, id);

    const logGroup = new logs.LogGroup(this, "Logs", {
      retention: logs.RetentionDays.ONE_MONTH, removalPolicy: RemovalPolicy.DESTROY,
    });
    const fn = (name: string, handler: string, statements: PolicyStatement[]) => {
      const made = new NodejsFunction(this, name, {
        entry: fileURLToPath(new URL("./certificateHandler.ts", import.meta.url)),
        handler,
        runtime: lambda.Runtime.NODEJS_24_X,
        architecture: lambda.Architecture.ARM_64,
        timeout: Duration.minutes(1),
        logGroup,
        bundling: { target: "node24" },
      });
      for (const statement of statements) made.addToRolePolicy(statement);
      return made;
    };

    const certificates = Stack.of(this).formatArn({ service: "acm", region: REGION, resource: "certificate", resourceName: "*" });
    const provider = new Provider(this, "Provider", {
      onEventHandler: fn("Request", "onEvent", [
        // A certificate has no ARN until it is requested.
        new PolicyStatement({
          actions: ["acm:RequestCertificate"],
          resources: ["*"],
          conditions: { StringEquals: { "aws:RequestedRegion": REGION } },
        }),
      ]),
      isCompleteHandler: fn("Settle", "isComplete", [
        new PolicyStatement({ actions: ["acm:DescribeCertificate", "acm:DeleteCertificate"], resources: [certificates] }),
      ]),
      queryInterval: Duration.seconds(30),
      // CloudFormation itself gives up after an hour, so this has to be first.
      totalTimeout: Duration.minutes(55),
      logGroup,
    });

    const resource = new CustomResource(this, "Resource", {
      serviceToken: provider.serviceToken,
      resourceType: "Custom::CloudFrontCertificate",
      properties: { Domain: domain },
    });
    this.certificate = acm.Certificate.fromCertificateArn(this, "Issued", resource.ref);
    this.validationName = resource.getAttString("ValidationName");
    this.validationValue = resource.getAttString("ValidationValue");
  }
}
