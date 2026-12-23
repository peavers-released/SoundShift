import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { App } from "aws-cdk-lib";
import { Match, Template } from "aws-cdk-lib/assertions";
import { CONTENT_SECURITY_POLICY, SiteStack } from "./stack";

const site = mkdtempSync(join(tmpdir(), "soundshift-site-"));
mkdirSync(join(site, "assets"));
writeFileSync(join(site, "index.html"), "<!doctype html>");
writeFileSync(join(site, "assets", "index-abc.js"), "");
after(() => rmSync(site, { recursive: true }));

// Bundling is esbuild's job at deploy time; the template doesn't need it.
const synth = (domain?: string) =>
  Template.fromStack(new SiteStack(new App({ context: { "aws:cdk:bundling-stacks": [] } }), "Test", { site, domain }));
const plain = synth();
const withDomain = synth("soundshift.forloop.space");

test("the bucket is private, and only CloudFront reads it", () => {
  plain.resourceCountIs("AWS::S3::Bucket", 1);
  plain.hasResourceProperties("AWS::S3::Bucket", {
    PublicAccessBlockConfiguration: {
      BlockPublicAcls: true, BlockPublicPolicy: true, IgnorePublicAcls: true, RestrictPublicBuckets: true,
    },
  });
  plain.hasResourceProperties("AWS::S3::BucketPolicy", {
    PolicyDocument: {
      Statement: Match.arrayWith([
        Match.objectLike({ Effect: "Deny", Condition: { Bool: { "aws:SecureTransport": "false" } } }),
        Match.objectLike({ Effect: "Allow", Action: "s3:GetObject", Principal: { Service: "cloudfront.amazonaws.com" } }),
      ]),
    },
  });
  plain.resourceCountIs("AWS::CloudFront::OriginAccessControl", 1);
});

test("addresses without a file get the app, as on Firebase", () => {
  plain.hasResourceProperties("AWS::CloudFront::Distribution", {
    DistributionConfig: {
      DefaultRootObject: "index.html",
      HttpVersion: "http2and3",
      DefaultCacheBehavior: Match.objectLike({ ViewerProtocolPolicy: "redirect-to-https", Compress: true }),
      CustomErrorResponses: [403, 404].map((ErrorCode) => (
        { ErrorCode, ResponseCode: 200, ResponsePagePath: "/index.html", ErrorCachingMinTTL: 0 }
      )),
    },
  });
});

test("/index.html is served as it is, as on Firebase", () => {
  plain.resourceCountIs("AWS::CloudFront::Function", 0);
});

test("the page may load its font and ask GitHub for the latest release", () => {
  plain.hasResourceProperties("AWS::CloudFront::ResponseHeadersPolicy", {
    ResponseHeadersPolicyConfig: {
      SecurityHeadersConfig: Match.objectLike({
        ContentSecurityPolicy: { ContentSecurityPolicy: CONTENT_SECURITY_POLICY, Override: true },
      }),
    },
  });
  for (const allowed of [
    "style-src 'self' https://fonts.googleapis.com", "font-src https://fonts.gstatic.com", "connect-src https://api.github.com",
  ]) assert.ok(CONTENT_SECURITY_POLICY.split("; ").includes(allowed), allowed);
});

test("hashed files are cached for a year and kept, and the rest is checked every time", () => {
  plain.hasResourceProperties("Custom::CDKBucketDeployment", {
    Exclude: ["*"],
    Include: ["assets/*"],
    Prune: false,
    SystemMetadata: { "cache-control": "public, max-age=31536000, immutable" },
  });
  plain.hasResource("Custom::CDKBucketDeployment", {
    Properties: Match.objectLike({
      Exclude: ["assets/*"],
      Prune: true,
      SystemMetadata: { "cache-control": "public, max-age=0, must-revalidate" },
      DistributionPaths: ["/*"],
    }),
    // New pages must not be up before the files they ask for.
    DependsOn: Match.arrayWith([Match.stringLikeRegexp("^UploadHashed")]),
  });
});

test("without a domain there is no certificate to wait for", () => {
  plain.resourceCountIs("Custom::CloudFrontCertificate", 0);
  plain.hasResourceProperties("AWS::CloudFront::Distribution", { DistributionConfig: { Aliases: Match.absent() } });
});

test("with a domain, CloudFront answers on it with the certificate", () => {
  const [certificate] = Object.keys(withDomain.findResources("Custom::CloudFrontCertificate", { Properties: { Domain: "soundshift.forloop.space" } }));
  withDomain.hasResourceProperties("AWS::CloudFront::Distribution", {
    DistributionConfig: {
      Aliases: ["soundshift.forloop.space"],
      ViewerCertificate: { AcmCertificateArn: { Ref: certificate }, SslSupportMethod: "sni-only", MinimumProtocolVersion: Match.stringLikeRegexp("^TLSv1\\.[23]") },
    },
  });
  withDomain.hasOutput("ValidationName", { Value: { "Fn::GetAtt": [certificate, "ValidationName"] } });
});

test("attaching the domain changes nothing else about the distribution or the bucket", () => {
  for (const type of ["AWS::CloudFront::Distribution", "AWS::S3::Bucket"]) {
    assert.deepEqual(Object.keys(withDomain.findResources(type)), Object.keys(plain.findResources(type)));
  }
});

test("the certificate's Lambdas may only use ACM, and only in us-east-1", () => {
  const acm = Object.values(withDomain.findResources("AWS::IAM::Policy"))
    .flatMap((policy) => policy.Properties.PolicyDocument.Statement)
    .filter((statement) => JSON.stringify(statement.Action).includes("acm:"));
  const arn = { "Fn::Join": ["", ["arn:", { Ref: "AWS::Partition" }, ":acm:us-east-1:", { Ref: "AWS::AccountId" }, ":certificate/*"]] };
  assert.deepEqual(acm, [
    { Action: "acm:RequestCertificate", Effect: "Allow", Resource: "*", Condition: { StringEquals: { "aws:RequestedRegion": "us-east-1" } } },
    { Action: ["acm:DescribeCertificate", "acm:DeleteCertificate"], Effect: "Allow", Resource: arn },
  ]);
});
