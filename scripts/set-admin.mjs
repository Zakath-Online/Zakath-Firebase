// Grants or revokes the Diwan admin claim (ADR 0011). This is the only way to make an admin.
//
// Usage:
//   GOOGLE_APPLICATION_CREDENTIALS=path/to/service-account.json \
//     pnpm set-admin <email> [--revoke] [--project zakath-online-production]
//
// The person must already have signed in to Hawl or Diwan once and verified their email.
import { initializeApp, applicationDefault } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

const args = process.argv.slice(2);
const email = args.find((a) => !a.startsWith('--'));
const revoke = args.includes('--revoke');
const projectFlag = args.indexOf('--project');
const projectId = projectFlag >= 0 ? args[projectFlag + 1] : undefined;

if (!email) {
  console.error('Usage: pnpm set-admin <email> [--revoke] [--project <id>]');
  process.exit(1);
}

initializeApp({ credential: applicationDefault(), projectId });
const auth = getAuth();
const user = await auth.getUserByEmail(email);

if (!revoke && !user.emailVerified) {
  console.error(`${email} has not verified their email yet.`);
  process.exit(1);
}

const claims = { ...(user.customClaims ?? {}) };
if (revoke) delete claims.admin;
else claims.admin = true;

await auth.setCustomUserClaims(user.uid, claims);
// Ends existing sessions so the change applies at the next sign-in.
await auth.revokeRefreshTokens(user.uid);
console.log(`${revoke ? 'Revoked' : 'Granted'} admin for ${email} (${user.uid}).`);
