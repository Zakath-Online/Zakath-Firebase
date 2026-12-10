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
  writeBatch,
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

describe('website tickets', () => {
  const ticketId = '5ca38474-514c-4d97-b2d4-7813b1a9f7c7';
  const ticket = (overrides: Record<string, unknown> = {}) => ({
    uid: null,
    email: 'visitor@example.com',
    name: 'Visitor',
    category: 'complaint',
    subject: 'Calculator question',
    status: 'new',
    source: 'website',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    ...overrides,
  });
  const message = (overrides: Record<string, unknown> = {}) => ({
    author: 'user',
    authorName: 'Visitor',
    body: 'Hello',
    internal: false,
    createdAt: serverTimestamp(),
    ...overrides,
  });
  const submit = (t = ticket(), m = message(), id = ticketId, messageId = ticketId) => {
    const db = visitor();
    const batch = writeBatch(db);
    batch.set(doc(db, 'tickets', id), t);
    batch.set(doc(db, 'tickets', id, 'messages', messageId), m);
    return batch.commit();
  };

  it('accepts a ticket and its first message together', async () => {
    await assertSucceeds(submit());
  });

  it('rejects a ticket without its message, and a message without its ticket', async () => {
    await assertFails(setDoc(doc(visitor(), 'tickets', ticketId), ticket()));
    await assertFails(setDoc(doc(visitor(), 'tickets', ticketId, 'messages', ticketId), message()));
  });

  it('rejects adding a message to an existing ticket', async () => {
    await assertSucceeds(submit());
    const later = '0f0f0f0f-0f0f-4f0f-8f0f-0f0f0f0f0f0f';
    await assertFails(setDoc(doc(visitor(), 'tickets', ticketId, 'messages', later), message()));
    await assertFails(setDoc(doc(visitor(), 'tickets', ticketId, 'messages', ticketId), message()));
  });

  it.each([
    ['a user id', ticket({ uid: 'u1' }), message()],
    ['a status other than new', ticket({ status: 'resolved' }), message()],
    ['an app source', ticket({ source: 'app' }), message()],
    ['an unknown topic', ticket({ category: 'spam' }), message()],
    ['an admin message', ticket(), message({ author: 'admin' })],
    ['an internal note', ticket(), message({ internal: true })],
    ['a different author name', ticket(), message({ authorName: 'Someone else' })],
    ['an empty message', ticket(), message({ body: '' })],
    ['a client-chosen time', ticket({ createdAt: Timestamp.fromMillis(0) }), message()],
  ])('rejects %s', async (_label, t, m) => {
    await assertFails(submit(t, m));
  });

  it('rejects a message id that differs from the ticket id', async () => {
    await assertFails(
      submit(ticket(), message(), ticketId, '0f0f0f0f-0f0f-4f0f-8f0f-0f0f0f0f0f0f'),
    );
  });

  it('cannot be read by clients', async () => {
    await assertSucceeds(submit());
    await assertFails(getDoc(doc(visitor(), 'tickets', ticketId)));
  });
});

describe('everything else', () => {
  it.each([
    'users/u1',
    'users/u1/holdings/h1',
    'keys/u1',
    'twoFactor/u1',
    'tickets/t1',
    'adminAudit/a1',
    'remindersSent/r1',
  ])('denies signed-in and anonymous clients on %s', async (path) => {
    const owner = env.authenticatedContext('u1', { email_verified: true }).firestore();
    const admin = env.authenticatedContext('a1', { admin: true }).firestore();
    for (const db of [visitor(), owner, admin]) {
      await assertFails(getDoc(doc(db, path)));
      await assertFails(setDoc(doc(db, path), { x: 1 }));
    }
  });
});
