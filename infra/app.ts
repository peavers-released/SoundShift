import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { ALARM_EMAIL, Alarms, GitHubDeployRole, PeaversApp } from "@peavers/cdk";
import { Stack } from "aws-cdk-lib";
import { Subscription, SubscriptionProtocol, Topic } from "aws-cdk-lib/aws-sns";
import { DEPLOY_ROLE, SiteStack } from "./stack";

const site = fileURLToPath(new URL("../website/dist", import.meta.url));
if (!existsSync(`${site}/index.html`)) {
  throw new Error("The site isn't built: run `npm run build` in website/ first.");
}

// The site has an AWS project to itself. Other AWS sign-ins on the same computer must not get it.
const app = new PeaversApp({ app: "soundshift", environment: "prod", owner: "peavers" });

const domain = app.setting("domain") || undefined;
const stack = new SiteStack(app, "SoundShift", { env: app.target, site, domain });

// Given only the address, `Alarms` puts it in a resource's name, and GitHub shows those in this repository's public logs.
const topic = new Topic(stack, "AlarmTopic", { displayName: "SoundShift alarms" });
new Subscription(topic, "Email", { topic, protocol: SubscriptionProtocol.EMAIL, endpoint: ALARM_EMAIL });

const alarms = new Alarms(stack, "Alarms", { app: "SoundShift", to: topic });
// Off its domain, the site has no address of its own to watch.
if (domain) alarms.site(`https://${domain}`);
alarms.functions();

// A stack of its own, deployed by hand, so that a run on GitHub never changes what lets it in.
new GitHubDeployRole(new Stack(app, "SoundShiftGitHub", { env: app.target }), "Default", {
  repository: "peavers-released/SoundShift", branch: "master", roleName: DEPLOY_ROLE,
});
