# The SoundShift website on AWS

The CDK app that hosts `website/`: a private S3 bucket behind CloudFront, in an AWS project of its own.
Firebase Hosting still serves https://sound-shift.web.app, and `deploy-website.yml` still deploys there.

| | |
|---|---|
| `cdk.json` | `account` and `region`: the AWS project's number and Region. `domain`: the site's address. Emptying it takes the site off that address |
| `stack.ts` | the bucket, CloudFront, its headers and the upload |
| `certificate.ts`, `certificateHandler.ts` | the certificate, which CloudFront needs from us-east-1. An AWS project can't have a stack there, so a Lambda asks for it |

Any address without a file gets the app with a 200, as on Firebase. Files in `assets/` have a hash in
their names and are cached for a year; everything else is checked on every visit. The
Content-Security-Policy in `stack.ts` lists the other hosts the page may use, so a new one goes there too.

## Working on it

```sh
cd website && npm ci && npm run build      # the site, into website/dist/
cd ../infra && npm ci
npm run build                              # types only
npm test
npm run synth
```

## Deploying

`account` in `cdk.json` is the only account this deploys to: a deploy signed in to any other is refused.

```sh
aws login --profile soundshift
export AWS_PROFILE=soundshift       # PowerShell: $env:AWS_PROFILE = "soundshift"
npx cdk bootstrap                   # once
npx cdk diff
npm run deploy
```

The site is then at the `SiteUrl` output. Every later change is the same: build `website/`, then
`npm run deploy`.

## The domain

DNS for forloop.space is at Cloudflare. Two CNAME records there belong to this site, both **DNS only**
(grey cloud):

- the one in the outputs `ValidationName` and `ValidationValue`, which proves the domain is ours. Leave
  it there for good: the certificate is renewed through it.
- `soundshift`, to the `CloudFrontDomain` output.

A deploy that sets or changes `domain` waits for the first one, for 55 minutes at most, and then undoes
itself. While it waits, read the record with:

```sh
aws acm list-certificates --region us-east-1
aws acm describe-certificate --region us-east-1 --certificate-arn <arn> \
  --query "Certificate.DomainValidationOptions[0].ResourceRecord"
```

## Going back

- **To Firebase:** nothing to do while Firebase Hosting is running: sound-shift.web.app is separate from this.
- **To an earlier version of the site:** check out that commit, build `website/` and deploy.
- **Off the domain:** remove the `soundshift` record, then empty `domain` and deploy.
- **Everything:** `npx cdk destroy`, after removing the `soundshift` record. The bucket goes too; all that is in it is built from this repository.
