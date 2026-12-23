import { CfnOutput, Duration, RemovalPolicy, Stack, type StackProps } from "aws-cdk-lib";
import * as cloudfront from "aws-cdk-lib/aws-cloudfront";
import { S3BucketOrigin } from "aws-cdk-lib/aws-cloudfront-origins";
import * as logs from "aws-cdk-lib/aws-logs";
import * as s3 from "aws-cdk-lib/aws-s3";
import { BucketDeployment, CacheControl, Source } from "aws-cdk-lib/aws-s3-deployment";
import type { Construct } from "constructs";
import { CloudFrontCertificate } from "./certificate";

export interface SiteProps extends StackProps {
  /** The folder with the built site. */
  site: string;
  /** The site's own domain. Without one it only answers on its cloudfront.net address. */
  domain?: string;
}

/** Vite puts a hash of the content in the names of these files, so they never change. */
const HASHED = "assets/*";

/** The SoundShift website: a private bucket with the built site, and CloudFront in front of it. */
export class SiteStack extends Stack {
  constructor(scope: Construct, id: string, { site, domain, ...props }: SiteProps) {
    super(scope, id, props);

    // Everything in it is built from this repository, so it goes when the stack goes.
    const bucket = new s3.Bucket(this, "Site", {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      removalPolicy: RemovalPolicy.DESTROY,
      autoDeleteObjects: true,
    });

    const certificate = domain ? new CloudFrontCertificate(this, "Certificate", { domain }) : undefined;

    const cdn = new cloudfront.Distribution(this, "Cdn", {
      comment: "SoundShift website",
      defaultRootObject: "index.html",
      ...(domain && certificate && { domainNames: [domain], certificate: certificate.certificate }),
      defaultBehavior: {
        origin: S3BucketOrigin.withOriginAccessControl(bucket),
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        cachePolicy: cloudfront.CachePolicy.CACHING_OPTIMIZED,
        compress: true,
        responseHeadersPolicy: this.headers(),
      },
      // Any address without a file is the app, as on Firebase. S3 says 403 rather than 404 for a
      // missing file, because CloudFront may read the bucket's files but not list them.
      errorResponses: [403, 404].map((httpStatus) => ({
        httpStatus, responseHttpStatus: 200, responsePagePath: "/index.html", ttl: Duration.seconds(0),
      })),
      httpVersion: cloudfront.HttpVersion.HTTP2_AND_3,
      priceClass: cloudfront.PriceClass.PRICE_CLASS_100,
    });

    const upload = {
      sources: [Source.asset(site)],
      destinationBucket: bucket,
      logGroup: new logs.LogGroup(this, "UploadLogs", {
        retention: logs.RetentionDays.ONE_MONTH, removalPolicy: RemovalPolicy.DESTROY,
      }),
    };
    // First, and without removing older ones: pages that are still open ask for those.
    const hashed = new BucketDeployment(this, "UploadHashed", {
      ...upload,
      exclude: ["*"],
      include: [HASHED],
      prune: false,
      cacheControl: [CacheControl.fromString("public, max-age=31536000, immutable")],
    });
    const rest = new BucketDeployment(this, "UploadRest", {
      ...upload,
      exclude: [HASHED],
      cacheControl: [CacheControl.fromString("public, max-age=0, must-revalidate")],
      distribution: cdn,
      distributionPaths: ["/*"],
    });
    rest.node.addDependency(hashed);

    new CfnOutput(this, "SiteUrl", { value: `https://${domain ?? cdn.distributionDomainName}` });
    new CfnOutput(this, "CloudFrontDomain", { value: cdn.distributionDomainName });
    new CfnOutput(this, "DistributionId", { value: cdn.distributionId });
    if (certificate) {
      new CfnOutput(this, "ValidationName", { value: certificate.validationName });
      new CfnOutput(this, "ValidationValue", { value: certificate.validationValue });
    }
  }

  private headers() {
    return new cloudfront.ResponseHeadersPolicy(this, "Headers", {
      comment: "SoundShift website",
      securityHeadersBehavior: {
        // As on Firebase. Not for subdomains: this site doesn't speak for them.
        strictTransportSecurity: { accessControlMaxAge: Duration.days(365), includeSubdomains: false, override: true },
        contentTypeOptions: { override: true },
        frameOptions: { frameOption: cloudfront.HeadersFrameOption.DENY, override: true },
        referrerPolicy: {
          referrerPolicy: cloudfront.HeadersReferrerPolicy.STRICT_ORIGIN_WHEN_CROSS_ORIGIN, override: true,
        },
        contentSecurityPolicy: { contentSecurityPolicy: CONTENT_SECURITY_POLICY, override: true },
      },
    });
  }
}

/** The site's own files, the font it takes from Google, and GitHub's API, which knows the latest release. */
export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "style-src 'self' https://fonts.googleapis.com",
  "font-src https://fonts.gstatic.com",
  "connect-src https://api.github.com",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join("; ");
