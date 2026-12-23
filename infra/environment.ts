/** No AWS account has this number, so nothing can be deployed to it. */
export const NO_ACCOUNT = "000000000000";

/**
 * The account to deploy to: the one cdk.json names, whoever is signed in. While it names none, the
 * app still builds, for an account that doesn't exist, and the CDK refuses to deploy it.
 */
export function targetAccount(expected: string, signedIn: string | undefined): string {
  if (!expected) return NO_ACCOUNT;
  if (!/^\d{12}$/.test(expected)) throw new Error(`"account" in cdk.json must be 12 digits, not "${expected}".`);
  if (signedIn && signedIn !== expected) {
    throw new Error(`Signed in to AWS account ${signedIn}, but SoundShift belongs in ${expected}.`);
  }
  return expected;
}
