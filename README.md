# Zakath-Firebase

Firebase configuration shared by every Zakath Online surface:

| Surface                     | Repository                                                    | Uses Firebase for                           |
| --------------------------- | ------------------------------------------------------------- | ------------------------------------------- |
| zakath.online               | [Zakath-Web](https://github.com/Zakath-Online/Zakath-Web)     | Waitlist sign-ups and contact requests      |
| app.zakath.online (Hawl)    | [Zakath-App](https://github.com/Zakath-Online/Zakath-App)     | Sign-in, encrypted records, support tickets |
| admin.zakath.online (Diwan) | [Zakath-Admin](https://github.com/Zakath-Online/Zakath-Admin) | Admin sign-in, tickets, accounts, waitlist  |

Everything runs on the free Spark plan ([ADR 0010](https://github.com/Zakath-Online/Zakath-Docs/blob/main/decisions/0010-firebase-auth-and-firestore-on-free-tiers.md)). Hawl and Diwan run on Cloudflare Workers and reach Firestore with a service account, so the security rules here deny all client access except two creates from the website: a waitlist entry, and a support request (a ticket with its first message).

## Contents

- `firestore.rules`: security rules.
- `firestore.indexes.json`: composite indexes.
- `tests/`: rules tests, run in the Firestore emulator.
- `scripts/set-admin.mjs`: grants or revokes the Diwan admin claim.

## Data model

| Path                                                   | Written by               | Contents                                                         |
| ------------------------------------------------------ | ------------------------ | ---------------------------------------------------------------- |
| `users/{uid}`                                          | Hawl                     | Profile and reminder settings                                    |
| `users/{uid}/holdings/{id}`, `liabilities/{id}`        | Hawl                     | Category and currency in clear; values encrypted                 |
| `users/{uid}/years/{hijriYear}`                        | Hawl                     | Hawl date, status, encrypted calculation                         |
| `users/{uid}/years/{y}/snapshot/{id}`, `payments/{id}` | Hawl                     | Encrypted                                                        |
| `users/{uid}/audit/{id}`                               | Hawl                     | Event types only                                                 |
| `keys/{uid}`                                           | Hawl                     | The user's wrapped data key; deleted first when the account goes |
| `twoFactor/{uid}`                                      | Hawl                     | Encrypted TOTP secret, hashed backup codes                       |
| `remindersSent/{uid_date_days}`                        | Hawl cron                | Claims a reminder so it is sent once                             |
| `tickets/{id}`, `tickets/{id}/messages/{id}`           | Hawl, the website, Diwan | Support threads; Diwan adds replies and internal notes           |
| `waitlist/{sha256(email)}`                             | The website              | Name, email, optional phone, consent                             |
| `adminAudit/{id}`                                      | Diwan                    | Every admin action                                               |

Ids that come from users (record, ticket and payment ids) are UUIDs and are validated before they become part of a path.

## Development

Requires Node.js 26, pnpm 12 and Java 21 (for the emulator).

```sh
pnpm install
pnpm test          # starts the Firestore emulator and runs the rules tests
```

## Setting up the Firebase projects

Done once by an owner. Everything stays on the free Spark plan; do not add a billing account.

1. Sign in: `pnpm exec firebase login`.
2. Create the two projects:
   ```sh
   pnpm exec firebase projects:create zakath-online-development --display-name "Zakath Online (dev)"
   pnpm exec firebase projects:create zakath-online-production --display-name "Zakath Online"
   ```
3. Register the three web apps in each project:
   ```sh
   for p in zakath-online-development zakath-online-production; do
     for app in "Website" "Hawl" "Diwan"; do
       pnpm exec firebase apps:create web "$app" --project "$p"
     done
   done
   ```
4. In the Firebase console for each project:
   - **Firestore:** create the `(default)` database in **asia-southeast1 (Singapore)**, production mode. The location cannot be changed later.
   - **Authentication → Sign-in method:** enable Email/Password and Google.
   - **Authentication → Settings → Authorized domains:** add `app.zakath.online` and `admin.zakath.online` (prod), and `localhost`.
   - **Project settings → Service accounts:** generate a private key. Store it in a password manager, never in a repository. Hawl and Diwan receive it as a Worker secret.
5. Deploy the rules and indexes: `pnpm deploy:dev`, then `pnpm deploy:prod`.
6. Make yourself an admin after signing in to Diwan once:
   ```sh
   GOOGLE_APPLICATION_CREDENTIALS=~/keys/zakath-online-production.json pnpm set-admin you@example.com --project zakath-online-production
   ```

## Licence

Apache-2.0. See [LICENSE](LICENSE).
