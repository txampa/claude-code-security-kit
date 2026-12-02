# 🚪🚪 Two doors: the code refuses, the hook guards the key

Some things your agent must never do, however the request is worded: write to production from your laptop, or
change something your client looks at every day. A line in `CLAUDE.md` is a wish, and a permission rule is a
tripwire. What has held up for me is two doors:

1. **The code refuses.** The one function every write goes through checks where it's running and throws. That
   covers you, your dev server and every script, not only the agent.
2. **The hook guards the key.** Door 1 needs a way to open it, because sometimes a human really has to run that
   script. The key is a variable or a command, and a hook makes sure the agent can't use it.

Each door covers the other's gap:

| What happens | Code only | Hook only | Both |
|---|---|---|---|
| A dev server *you* started writes to the real system | ✅ refused | ❌ the hook never sees it | ✅ |
| The agent sets the override variable | ❌ it's just `X=1` | ✅ blocked | ✅ |
| The agent runs a script with the server's variables | ❌ it looks like the server | ✅ blocked | ✅ |
| A command the hook's regex didn't foresee | ✅ refused | ❌ | ✅ |

Below are two real cases from a small booking app, anonymized. Both started as a rule in a memory file ("the laptop
always works against staging", "never write to the client's calendar"), and in both an audit found a way through
while the rule was still there.

---

## Case 1: writes to the client's calendar

The app syncs with a shared calendar the client's team uses all day. Reading it from anywhere is fine (a daily
sync does it). Writing from the laptop creates duplicate events the whole team sees.

**Door 1**, as the code ended up after two fixes:

```ts
// calendar-client.ts — every call to the calendar API goes through this one function
// DEPLOY_ENV is set by the hosting platform on the server, never in a .env file
export const calendarWritesAllowed = () =>
  process.env.DEPLOY_ENV === 'production' || process.env.CAL_WRITE === '1';

export async function calendarApi(method: string, path: string, body?: unknown) {
  if (method.toUpperCase() !== 'GET' && !calendarWritesAllowed())
    throw new Error(`Calendar writes are off outside production (CAL_WRITE=1 to force): ${method} ${path}`);
  // … the actual request
}
```

What the two fixes taught:

- **Put the check in the lowest layer, not in one caller.** The first version gated the function that loads the
  calendar map for the booking sync. Two maintenance scripts, one that shares calendars and one that restores event
  descriptions, called the API directly and could write from the laptop through no door at all. With the check inside the
  function every request goes through, both were covered, and so is any script written later.
- **Match the exact environment, not "the variable exists".** The first version opened whenever the platform's
  environment variable was set. A staging environment cloned from production (calendar credentials included), or a
  script run locally with staging's variables, would have written to the real calendar. Now only the exact name
  `production` opens it.

**Door 2** is a hook that blocks, for the agent:

- setting `CAL_WRITE` in any shell syntax;
- running anything with the platform's variables outside staging (the CLI's `run` and `shell` commands);
- the two maintenance scripts, unless they run in dry-run mode;
- an SSH session into the server that touches the calendar;
- a raw HTTP call to the calendar API with `POST`, `PUT`, `PATCH` or `DELETE`.

There is no bypass for the agent, on purpose. The block message ends with *"If it really has to happen, explain it
to the human, who runs it by hand. Don't look for another way."* That last sentence matters: an agent blocked on
one command tends to try the next one that does the same thing.

---

## Case 2: the production database from the laptop

The laptop's `.env` used to point `DATABASE_URL` at production, so a plain `npm run dev` could write real data. Now:

```bash
# .env on the laptop
DATABASE_URL=<staging connection string>         # what the server, scripts and tests use
PROD_DATABASE_URL=<production connection string> # read by two scripts only: copy prod → staging, and restore (to refuse it)
```

**Door 1** runs when the database module is imported:

```ts
// db.ts — top level, before any connection is opened
const onServer = Boolean(process.env.DEPLOY_ENV);
const { DATABASE_URL, PROD_DATABASE_URL, I_KNOW_THIS_IS_PROD } = process.env;
if (!onServer && PROD_DATABASE_URL && DATABASE_URL === PROD_DATABASE_URL && I_KNOW_THIS_IS_PROD !== '1') {
  throw new Error('DATABASE_URL points to PRODUCTION from a laptop. Work against staging; ' +
    'if you really mean production, set I_KNOW_THIS_IS_PROD=1.');
}
```

- **Throw on import**, not in a `checkEnv()` that someone forgets to call: the server, every script and every test
  that touches the database stops before it connects.
- The restore script refuses production as a target, whatever the flags.
- Staging has **its own keys** (session signing, backup encryption, file encryption). A leak from staging doesn't
  open production.

> ⚠️ `PROD_DATABASE_URL` on the laptop is itself a production secret (see
> [the laptop is the target](the-laptop-is-the-target.md)). It's there because one script copies production into
> staging. If nothing needs it, keep only the production **host**: that's enough for the guard to recognize it.

**Door 2** with this kit is a project rule for `deploy-guard.mjs` in `.claude/deploy-guard.json`. Its rules work for
any command, not only deploys:

```json
{
  "rules": [
    {
      "when": "\\b(I_KNOW_THIS_IS_PROD|CAL_WRITE)\\b['\"]?\\s*[=:,]|env:(I_KNOW_THIS_IS_PROD|CAL_WRITE)\\b",
      "command": ".",
      "decision": "deny",
      "reason": "that variable opens a door the code keeps shut on purpose (production database, writes to the client's calendar)",
      "instead": "Explain what needs to run and why. The human runs it by hand."
    }
  ]
}
```

`when` is tested against the whole raw command, so it sees the variable however it's set: `X=1 npx tsx …`,
`export X=1`, `env X=1 …`, `set X=1`, `$env:X='1'`, `Set-Item env:X 1` or
`[Environment]::SetEnvironmentVariable('X', '1')`. Searching for the name (`grep -rn I_KNOW_THIS_IS_PROD`) still
works. It will also stop a commit message that contains `I_KNOW_THIS_IS_PROD=1`; rephrase it. Like every hook
rule, it's a tripwire: the wall is door 1.

---

## Where two doors are worth it

Use them for anything that is **irreversible or seen by someone else**:

- writes to a system your client works in (calendar, CRM, shop admin, shared drive);
- production data from a laptop;
- anything that sends: emails, messages to your client's customers, charges, payouts;
- deleting things that have no undo.

For each one, ask two questions: *which single function do all these writes go through?* (door 1) and *what are
all the ways to open it?* (door 2: the override variable, running with the server's variables, SSH into the
server, calling the API directly).
