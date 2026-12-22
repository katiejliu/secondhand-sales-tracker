import assert from 'node:assert/strict';
import test from 'node:test';
import { createClient } from '@supabase/supabase-js';
import { createAuthSession } from '../src/auth-session.js';

class Storage {
  constructor(entries = []) { this.values = new Map(entries); }
  get length() { return this.values.size; }
  key(index) { return [...this.values.keys()][index] ?? null; }
  getItem(key) { return this.values.get(key) ?? null; }
  setItem(key, value) { this.values.set(key, String(value)); }
  removeItem(key) { this.values.delete(key); }
}

function harness(local = new Storage(), session = new Storage()) {
  const requests = [];
  let id = 0;
  const makeClient = (url, key, options) => createClient(url, key, {
    ...options,
    global: {
      fetch: async (input, init) => {
        const url = String(input);
        requests.push(url);
        if (url.includes('/token?') || url.includes('/signup')) {
          const body = JSON.parse(init.body);
          if (body.email === 'rejected@example.test') {
            return new Response(JSON.stringify({ msg: 'Invalid login credentials' }), {
              status: 400, headers: { 'Content-Type': 'application/json' }
            });
          }
          const id = body.email === 'other@example.test' ? 'other-fictional-user' : 'fictional-user';
          const user = { id, aud: 'authenticated', role: 'authenticated' };
          return new Response(JSON.stringify({
            access_token: 'fictional-access-token', refresh_token: 'fictional-refresh-token',
            token_type: 'bearer', expires_in: 3600, user
          }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        if (url.includes('/logout')) return new Response(null, { status: 204 });
        throw new Error(`Unexpected mock request: ${url}`);
      }
    }
  });
  const open = (tab = session) => createAuthSession('https://fictional.supabase.co', 'sb_publishable_fake', {
    local, session: tab, makeClient, newId: () => `test-${++id}`
  });
  return { local, session, requests, open };
}

const userId = async (manager) => (await manager.client.auth.getSession()).data.session?.user.id ?? null;

test('Unchecked sign-in survives a reload in the tab but not a new browser session', async () => {
  const h = harness();
  const first = h.open();
  await first.signIn('person@example.test', 'fictional-password', undefined, false);
  assert.equal(await userId(first), 'fictional-user');
  assert.equal(h.local.length, 0);
  assert.ok([...h.session.values.values()].some((value) => value.includes('fictional-refresh-token')));
  assert.ok(!JSON.stringify([...h.session.values.values()]).includes('fictional-password'));

  const reloaded = h.open();
  assert.equal(await userId(reloaded), 'fictional-user');
  const restarted = h.open(new Storage());
  assert.equal(await userId(restarted), null);
  await reloaded.signOut();
  assert.equal(await userId(reloaded), null);
  const afterSignOut = h.open();
  assert.equal(await userId(afterSignOut), null);
  for (const manager of [first, reloaded, restarted, afterSignOut]) await manager.client.auth.dispose();
});

test('Checked sign-in persists, refreshes and is removed by sign-out', async () => {
  const h = harness();
  const first = h.open();
  await first.signIn('person@example.test', 'fictional-password', undefined, true);
  assert.ok([...h.local.values.values()].some((value) => value.includes('fictional-refresh-token')));
  assert.ok(!JSON.stringify([...h.local.values.values()]).includes('fictional-password'));
  const restarted = h.open(new Storage());
  assert.equal(await userId(restarted), 'fictional-user');
  const { error } = await restarted.client.auth.refreshSession();
  assert.equal(error, null);
  assert.ok(h.requests.some((url) => url.includes('grant_type=refresh_token')));
  await restarted.signOut();
  assert.equal(h.local.length, 0);
  const afterSignOut = h.open(new Storage());
  assert.equal(await userId(afterSignOut), null);
  for (const manager of [first, restarted, afterSignOut]) await manager.client.auth.dispose();
});

test('Switching persistence removes stale credentials and isolates session-only tab channels', async () => {
  const h = harness();
  const first = h.open();
  await first.signIn('person@example.test', 'fictional-password', undefined, true);
  await first.signOut();
  h.local.setItem('sb-fictional-auth-token', 'stale');
  await first.signIn('person@example.test', 'fictional-password', undefined, false);
  assert.equal(h.local.getItem('sb-fictional-auth-token'), null);
  const reload = h.open();
  assert.equal(await userId(reload), 'fictional-user');
  assert.notEqual(first.client.auth.storageKey, reload.client.auth.storageKey);
  await reload.signOut();
  await reload.signIn('person@example.test', 'fictional-password', undefined, true);
  assert.equal([...h.session.values.keys()].some((key) => key === 'sb-fictional-auth-token-session'), false);
  assert.ok(h.local.getItem('sb-fictional-auth-token'));
  await reload.signOut();
  for (const manager of [first, reload]) await manager.client.auth.dispose();
});

test('Different session-only users stay isolated, and signing one out leaves the other signed in', async () => {
  const h = harness();
  const first = h.open(new Storage());
  const second = h.open(new Storage());
  await first.signIn('person@example.test', 'fictional-password', undefined, false);
  await second.signIn('other@example.test', 'fictional-password', undefined, false);
  assert.notEqual(first.client.auth.storageKey, second.client.auth.storageKey);
  assert.equal(await userId(first), 'fictional-user');
  assert.equal(await userId(second), 'other-fictional-user');
  await first.signOut();
  assert.equal(await userId(first), null);
  assert.equal(await userId(second), 'other-fictional-user');
  await second.signOut();
  await first.client.auth.dispose();
  await second.client.auth.dispose();
});

test('An existing persistent session remains available after the update', async () => {
  const h = harness();
  const first = h.open();
  await first.signIn('person@example.test', 'fictional-password', undefined, true);
  const updated = h.open(new Storage());
  assert.equal(await userId(updated), 'fictional-user');
  await updated.signOut();
  await first.client.auth.dispose();
  await updated.client.auth.dispose();
});

test('Sign-up honors the checkbox, and failed sign-in cannot restore stale credentials', async () => {
  const h = harness();
  const first = h.open();
  assert.equal(await first.signUp('person@example.test', 'fictional-password', undefined, 'https://example.test/', true), true);
  const restarted = h.open(new Storage());
  assert.equal(await userId(restarted), 'fictional-user');
  await restarted.signOut();
  h.local.setItem('sb-fictional-auth-token', 'stale');
  await assert.rejects(() => restarted.signIn('rejected@example.test', 'fictional-password', undefined, false), /Invalid login credentials/);
  assert.equal(h.local.getItem('sb-fictional-auth-token'), null);
  assert.equal(await userId(restarted), null);
  await first.client.auth.dispose();
  await restarted.client.auth.dispose();
});

test('Auth change handlers continue receiving sign-in and sign-out after switching storage', async () => {
  const h = harness();
  const manager = h.open();
  const events = [];
  manager.onAuthChange((id, event) => events.push([id, event]));
  await manager.signIn('person@example.test', 'fictional-password', undefined, true);
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.ok(events.some(([id, event]) => id === 'fictional-user' && event === 'SIGNED_IN'));
  await manager.signOut();
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.ok(events.some(([id, event]) => id === null && event === 'SIGNED_OUT'));
  await manager.client.auth.dispose();
});
