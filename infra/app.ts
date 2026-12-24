import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { GitHubDeployRole, PeaversApp } from "@peavers/cdk";
import { Stack } from "aws-cdk-lib";
import { DEPLOY_ROLE, SiteStack } from "./stack";

const site = fileURLToPath(new URL("../website/dist", import.meta.url));
if (!existsSync(`${site}/index.html`)) {
  throw new Error("The site isn't built: run `npm run build` in website/ first.");
}

// The site has an AWS project to itself. Other AWS sign-ins on the same computer must not get it.
const app = new PeaversApp({ app: "soundshift", environment: "prod", owner: "peavers" });

new SiteStack(app, "SoundShift", { env: app.target, site, domain: app.setting("domain") || undefined });

// A stack of its own, deployed by hand, so that a run on GitHub never changes what lets it in.
new GitHubDeployRole(new Stack(app, "SoundShiftGitHub", { env: app.target }), "Default", {
  repository: "peavers-released/SoundShift", branch: "master", roleName: DEPLOY_ROLE,
});
