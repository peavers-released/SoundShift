import { CfnOutput, Stack, type StackProps } from "aws-cdk-lib";
import * as iam from "aws-cdk-lib/aws-iam";
import type { Construct } from "constructs";

const ISSUER = "token.actions.githubusercontent.com";

/** Also written in deploy-website.yml, which can't read it from here. */
export const DEPLOY_ROLE = "soundshift-github-deploy";

/**
 * Lets GitHub Actions deploy the site without a stored key: GitHub signs a short-lived token for each
 * run, and AWS trades it for an hour of this role.
 *
 * A stack of its own, deployed by hand, so that a run on GitHub never changes what lets it in.
 */
export class GitHubDeployStack extends Stack {
  constructor(scope: Construct, id: string, { repository, branch, ...props }: StackProps & { repository: string; branch: string }) {
    super(scope, id, props);

    const github = new iam.OidcProviderNative(this, "GitHub", {
      url: `https://${ISSUER}`,
      clientIds: ["sts.amazonaws.com"],
    });
    const role = new iam.Role(this, "Deploy", {
      roleName: DEPLOY_ROLE,
      description: `GitHub Actions in ${repository}, on ${branch} only`,
      // The repository is public. Pull requests, tags and other branches have another subject.
      assumedBy: new iam.OpenIdConnectPrincipal(github, {
        StringEquals: {
          [`${ISSUER}:aud`]: "sts.amazonaws.com",
          [`${ISSUER}:sub`]: `repo:${repository}:ref:refs/heads/${branch}`,
        },
      }),
    });
    // All that `cdk deploy` does, it does as these two roles, which `cdk bootstrap` made.
    role.addToPolicy(new iam.PolicyStatement({
      actions: ["sts:AssumeRole"],
      resources: ["deploy", "file-publishing"].map((name) => this.formatArn({
        service: "iam", region: "", resource: "role",
        resourceName: `cdk-hnb659fds-${name}-role-${this.account}-${this.region}`,
      })),
    }));

    new CfnOutput(this, "DeployRoleArn", { value: role.roleArn });
  }
}
