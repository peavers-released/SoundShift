import { StaticSite } from "@peavers/cdk";
import { Stack, type StackProps } from "aws-cdk-lib";
import { PriceClass } from "aws-cdk-lib/aws-cloudfront";
import type { Construct } from "constructs";

/** What GitHub deploys as. Also written in deploy-website.yml, which can't read it from here. */
export const DEPLOY_ROLE = "soundshift-github-deploy";

export interface SiteProps extends StackProps {
  /** The folder with the built site. */
  site: string;
  /** The site's own domain. Without one it only answers on its cloudfront.net address. */
  domain?: string;
}

/** The SoundShift website: a private bucket with the built site, and CloudFront in front of it. */
export class SiteStack extends Stack {
  constructor(scope: Construct, id: string, { site, domain, ...props }: SiteProps) {
    super(scope, id, props);

    // The id has to stay `Default`: with any other, AWS replaces the bucket and CloudFront.
    new StaticSite(this, "Default", {
      site,
      comment: "SoundShift website",
      domain,
      notFound: "app",
      contentSecurityPolicy: CONTENT_SECURITY_POLICY,
      pageCacheControl: "public, max-age=0, must-revalidate",
      priceClass: PriceClass.PRICE_CLASS_100,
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
