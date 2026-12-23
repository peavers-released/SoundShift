# The SoundShift website on AWS

The CDK app that hosts `website/`: a private S3 bucket behind CloudFront, in an AWS project of its own.
Firebase Hosting still serves https://sound-shift.web.app, and `deploy-website.yml` still deploys there.

| | |
|---|---|
| `cdk.json` | `account`: the AWS project's number. `domain`: empty, as the site has no domain of its own |
| `stack.ts` | the bucket, CloudFront, its headers and the upload |
| `certificate.ts`, `certificateHandler.ts` | only used when `domain` is set: the certificate, which CloudFront needs from us-east-1 |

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

Once, after making the AWS project: put its number in `cdk.json` as `account`. Until then nothing can
be deployed, and after that a deploy signed in to any other account is refused.

```sh
aws login --profile soundshift
export AWS_PROFILE=soundshift       # PowerShell: $env:AWS_PROFILE = "soundshift"
npx cdk bootstrap                   # once
npx cdk diff
npm run deploy
```

The site is then at the `SiteUrl` output. Every later change is the same: build `website/`, then
`npm run deploy`.

## Going back

- **To Firebase:** nothing to do while Firebase Hosting is running: sound-shift.web.app is separate from this.
- **To an earlier version of the site:** check out that commit, build `website/` and deploy.
- **Everything:** `npx cdk destroy`. The bucket goes too; all that is in it is built from this repository.
