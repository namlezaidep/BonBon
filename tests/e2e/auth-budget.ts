import {test} from '@playwright/test';
import {existsSync, readFileSync, writeFileSync} from 'node:fs';

// The suite signs in from one address, and the API allows 25 logins and 20 registrations per minute from it.
// Those limits protect real accounts, so the tests wait for their turn instead of the API being relaxed.
const limits = {login: 22, register: 17};
const windowMs = 61_000;

/** Call right before a login or registration. Time spent waiting is added to the running test's timeout. */
export async function authSlot(kind: keyof typeof limits) {
  const file = process.env.BONBON_E2E_BUDGET!; // on disk: a failed test starts a new worker process
  for (;;) {
    const used = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) as Record<string, number[]> : {};
    const recent = (used[kind] ?? []).filter((at) => at > Date.now() - windowMs);
    if (recent.length < limits[kind]) {
      writeFileSync(file, JSON.stringify({...used, [kind]: [...recent, Date.now()]}));
      return;
    }
    const wait = recent[0]! + windowMs - Date.now() + 50;
    test.setTimeout(test.info().timeout + wait);
    await new Promise((done) => setTimeout(done, wait));
  }
}
