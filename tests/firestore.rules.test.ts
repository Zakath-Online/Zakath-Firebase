import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
  deleteDoc,
  Timestamp,
} from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';

let env: RulesTestEnvironment;

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-zakath',
    firestore: { rules: readFileSync('firestore.rules', 'utf8') },
  });
});
afterAll(() => env.cleanup());
beforeEach(() => env.clearFirestore());

const idFor = (email: string) => createHash('sha256').update(email).digest('hex');
const visitor = () => env.unauthenticatedContext().firestore();
const entry = (overrides: Record<string, unknown> = {}) => ({
  name: 'Aisha Rahman',
  email: 'aisha@example.com',
  consent: true,
  source: 'website',
  createdAt: serverTimestamp(),
  ...overrides,
});

describe('waitlist', () => {
  it('accepts a valid entry with and without a phone number', async () => {
    await assertSucceeds(setDoc(doc(visitor(), 'waitlist', idFor('aisha@example.com')), entry()));
    await assertSucceeds(
      setDoc(
        doc(visitor(), 'waitlist', idFor('omar@example.com')),
        entry({ email: 'omar@example.com', phone: '+60 12-345 6789' }),
      ),
    );
  });

  it('rejects an id that is not the hash of the email', async () => {
    await assertFails(setDoc(doc(visitor(), 'waitlist', idFor('other@example.com')), entry()));
  });

  it.each([
    ['missing consent', { consent: false }],
    ['uppercase email', { email: 'Aisha@example.com' }],
    ['invalid email', { email: 'not-an-email' }],
    ['empty name', { name: '' }],
    ['long name', { name: 'x'.repeat(101) }],
    ['bad phone', { phone: 'call me' }],
    ['unknown field', { admin: true }],
    ['wrong source', { source: 'app' }],
    ['client-chosen time', { createdAt: Timestamp.fromMillis(0) }],
  ])('rejects %s', async (_label, overrides) => {
    const data = entry(overrides);
    await assertFails(setDoc(doc(visitor(), 'waitlist', idFor(String(data.email))), data));
  });

  it('cannot be read, changed, overwritten or deleted by clients', async () => {
    const id = idFor('aisha@example.com');
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'waitlist', id), entry());
    });
    const ref = doc(visitor(), 'waitlist', id);
    await assertFails(getDoc(ref));
    await assertFails(setDoc(ref, entry()));
    await assertFails(updateDoc(ref, { name: 'Changed' }));
    await assertFails(deleteDoc(ref));
  });
});

describe('everything else', () => {
  it.each(['users/u1', 'users/u1/holdings/h1', 'tickets/t1', 'adminAudit/a1', 'remindersSent/r1'])(
    'denies signed-in and anonymous clients on %s',
    async (path) => {
      const owner = env.authenticatedContext('u1', { email_verified: true }).firestore();
      const admin = env.authenticatedContext('a1', { admin: true }).firestore();
      for (const db of [visitor(), owner, admin]) {
        await assertFails(getDoc(doc(db, path)));
        await assertFails(setDoc(doc(db, path), { x: 1 }));
      }
    },
  );
});
