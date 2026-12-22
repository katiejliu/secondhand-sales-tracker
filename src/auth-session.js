import { createClient } from '@supabase/supabase-js';

// Each tab gets its own Supabase broadcast channel in session-only mode.
export function createAuthSession(url, key, {
  local = localStorage, session = sessionStorage, makeClient = createClient,
  newId = () => crypto.randomUUID()
} = {}) {
  const baseKey = `sb-${new URL(url).hostname.split('.')[0]}-auth-token`;
  const sessionKey = `${baseKey}-session`;
  const marker = `${sessionKey}-mode`;
  let generation = 0;
  let callback;
  let client;
  let persistent;

  function removeAuthKeys(storage, prefix) {
    const names = [];
    for (let i = 0; i < storage.length; i++) {
      const name = storage.key(i);
      if (name === prefix || name === `${prefix}-user` || name === `${prefix}-code-verifier` ||
          name === `${prefix}-flows-code-verifier` ||
          (name.startsWith(`${prefix}-flow-`) && name.endsWith('-code-verifier'))) names.push(name);
    }
    for (const name of names) storage.removeItem(name);
  }

  function clearAuth() {
    removeAuthKeys(local, baseKey);
    removeAuthKeys(session, sessionKey);
    session.removeItem(marker);
  }

  function listen() {
    if (!callback) return;
    const current = generation;
    client.auth.onAuthStateChange((event, authSession) => {
      setTimeout(() => {
        if (current === generation) callback(authSession?.user.id ?? null, event);
      }, 0);
    });
  }

  function start(remember) {
    persistent = remember;
    generation++;
    const storageKey = remember ? baseKey : `${baseKey}-tab-${newId()}`;
    if (!remember) session.setItem(marker, '1');
    const storage = remember ? local : {
      getItem: (name) => session.getItem(sessionKey + name.slice(storageKey.length)),
      setItem: (name, value) => session.setItem(sessionKey + name.slice(storageKey.length), value),
      removeItem: (name) => session.removeItem(sessionKey + name.slice(storageKey.length))
    };
    client = makeClient(url, key, {
      auth: { storage, storageKey, persistSession: true, autoRefreshToken: true }
    });
    listen();
  }

  start(!session.getItem(marker) && Boolean(local.getItem(baseKey)));

  async function prepare(remember) {
    const { data, error } = await client.auth.getSession();
    if (error) throw new Error(error.message);
    if (data.session) throw new Error('Already signed in. Sign out before signing in again.');
    await client.auth.dispose();
    generation++;
    clearAuth();
    start(remember);
  }

  return {
    get client() { return client; },
    onAuthChange(handler) {
      callback = handler;
      listen();
    },
    async signIn(email, password, captchaToken, remember) {
      await prepare(remember);
      const { error } = await client.auth.signInWithPassword({ email, password, options: { captchaToken } });
      if (error) throw new Error(error.message);
    },
    async signUp(email, password, captchaToken, emailRedirectTo, remember) {
      await prepare(remember);
      const { data, error } = await client.auth.signUp({ email, password, options: { captchaToken, emailRedirectTo } });
      if (error) throw new Error(error.message);
      return Boolean(data.session);
    },
    async signOut() {
      const { error } = await client.auth.signOut({ scope: 'local' });
      if (error) throw new Error(error.message);
      if (persistent) {
        removeAuthKeys(local, baseKey);
        session.removeItem(marker);
      } else {
        removeAuthKeys(session, sessionKey);
        session.setItem(marker, '1');
      }
    }
  };
}
