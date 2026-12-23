import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Annotations, App } from "aws-cdk-lib";
import { NO_ACCOUNT, targetAccount } from "./environment";
import { GitHubDeployStack } from "./github";
import { SiteStack } from "./stack";

const app = new App();
const context = (key: string) => String(app.node.tryGetContext(key) ?? "").trim();

const site = fileURLToPath(new URL("../website/dist", import.meta.url));
if (!existsSync(`${site}/index.html`)) {
  throw new Error("The site isn't built: run `npm run build` in website/ first.");
}

// The site has an AWS project to itself. Other AWS sign-ins on the same computer must not get it.
const account = targetAccount(context("account"), process.env.CDK_DEFAULT_ACCOUNT);

const env = { account, region: context("region") };

const stack = new SiteStack(app, "SoundShift", {
  env,
  site,
  domain: context("domain") || undefined,
});
new GitHubDeployStack(app, "SoundShiftGitHub", { env, repository: "peavers-released/SoundShift", branch: "master" });

if (account === NO_ACCOUNT) {
  Annotations.of(stack).addWarningV2(
    "soundshift:noAccount",
    "This can't be deployed yet: set \"account\" in infra/cdk.json to the number of SoundShift's AWS project.",
  );
}
