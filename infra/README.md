# The SoundShift website on AWS

The CDK app that hosts `website/`: a private S3 bucket behind CloudFront, in an AWS project of its own.
It is at https://soundshift.forloop.space. The old address, https://sound-shift.web.app, belongs to
Firebase and only redirects here (`firebase-redirect/`).

| | |
|---|---|
| `cdk.json` | `account` and `region`: the AWS project's number and Region. `domain`: the site's address. Emptying it takes the site off that address |
| `stack.ts` | what is this site's own: its address and its headers |
| `app.ts` | the site, and what lets GitHub Actions deploy, from `master` only and without a stored key |

The bucket, CloudFront, the certificate, the deploy role and the tags `app`, `env` and `owner` come from `@peavers/cdk`,
which is private: only its owner can install and deploy this folder.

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

`deploy-website.yml` deploys every change to `website/` or `infra/` that reaches `master`, and can be
started by hand on GitHub. Pull requests are only built and tested.

### By hand

`account` in `cdk.json` is the only account this deploys to: a deploy signed in to any other is refused.

```sh
export AWS_PROFILE=soundshift       # PowerShell: $env:AWS_PROFILE = "soundshift"
npx cdk bootstrap                   # once
npx cdk diff
npm run deploy                      # the site
npm run deploy:github               # what lets GitHub deploy: once, and after a change to the deploy role
```

GitHub never deploys the role itself. It names the repository and the branch, so renaming either
stops the deploys until `deploy:github` has run again.

## Alarms

An email goes to the address in `@peavers/cdk` when the site is down or a Lambda fails. It also tells when a site is back. AWS sends that
address a link once, and no alarm arrives until it has been opened. The link works for two days. After that,
subscribe the address to the topic again in the SNS console, which sends a new one.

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

- **To an earlier version of the site:** revert the commit on `master`, or check out the older one, build
  `website/` and deploy by hand.
- **The redirect from sound-shift.web.app:** in the Firebase console, under Hosting, roll back to the
  release before it. Firebase then serves the site as it was on that day.
- **Deploys from GitHub:** `npx cdk destroy SoundShiftGitHub`. The site stays up.
- **Off the domain:** remove the `soundshift` record, then empty `domain` and deploy.
- **Everything:** `npx cdk destroy --all`, after removing the `soundshift` record. The bucket goes too; all that is in it is built from this repository.
