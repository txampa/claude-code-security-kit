# 💻 The laptop is the target

After a well-known ransomware and double-extortion case at a large online shop, I checked whether the same could
happen to the small app I run for clients. The classic route (VPN, directory server, hypervisors, backup server)
doesn't exist there. What does exist is **one laptop and a handful of accounts that open every client at once**.
An infostealer on that laptop can end in total loss: data stolen, backups deleted, a ransom note.

If you work solo or in a small team with an agent, this is probably your threat model too. The agent makes it
sharper: it runs with your user's permissions, so whatever it can read, a prompt injection can try to send out.

## What an infostealer takes from a developer's laptop

- every `.env` file it finds;
- CLI tokens: GitHub, your cloud and hosting CLIs, package registries (they sit in plain files in your home folder);
- browser cookies, including live sessions to your hosting, DNS and email dashboards;
- shell history (see [secrets outside the chat](secrets-outside-the-chat.md));
- your agent's transcripts, with whatever was ever pasted into them;
- SSH keys.

Full-disk encryption protects a laptop that's stolen while it's off. It does nothing against malware running as you.

---

## 1. No production secrets in the development `.env`

The laptop works against staging, and staging has **its own keys**: session signing, backup encryption, file
encryption, storage tokens. One storage token shared by production and staging means a staging leak opens
production. Production values live on the server and in your password manager, nowhere else.

To make sure nobody "temporarily" points the laptop at production, see [two doors](two-doors.md).

## 2. Know what each secret opens

Write down, for each secret, what someone who has it can do. A few that surprise people:

- **The session-signing secret** is every user's login if your sessions are stateless signed cookies. If anything
  else is derived from it (a 2FA secret, say), it's MFA too.
- **An encryption key stored next to the data it encrypts**, both in the server's environment, protects against a
  leaked disk or backup, not against someone who has the environment.
- **A backup token that can delete** is a way to destroy your backups.

Don't derive unrelated secrets from one master secret. Give each key one job.

## 3. Browser sessions are keys

A stolen session cookie skips your password and your MFA. Hardware keys and passkeys stop phishing, but they don't
stop a cookie that's already been taken.

- Use a separate browser profile for admin consoles (hosting, DNS, storage, email domain), and sign out when you're done.
- Where a console lets you shorten session lifetime or bind sessions to a device, do it.
- The account that controls DNS and email can reset every other password. Treat it as the most valuable one.

## 4. Tokens with more scope than the job needs

The agent's CLIs are logged in as you. Whatever their tokens can do, a prompt injection can ask the agent to do.

An example from my own setup: I gave the GitHub CLI the `delete_repo` scope to delete two old forks. Scopes stay
until you remove them:

```bash
gh auth status                              # lists the token's scopes
gh auth refresh --remove-scopes delete_repo # back to what daily work needs
```

The same goes for cloud tokens: the app's storage token should write and read its own bucket, not change the
bucket's lock settings. Mine gets a `403` on the lock configuration, which is the right answer.

## 5. A copy nobody can delete, not even you

If someone has your account, a lock that the account owner can remove doesn't protect anything. What held up after
a few wrong turns:

- **Object Lock in COMPLIANCE mode, with a fixed retention.** In GOVERNANCE mode, or with a bucket lock an admin token
  can lift, the attacker just lifts it. One provider I looked at had no compliance mode at all.
- **Check what closing the account does.** At some providers, closing it deletes the locked data too. Others keep
  it for a grace period during which you can reopen.
- **A write-only credential for the uploader:** put and list, no read, no delete. The server can add copies, and it
  can't read or destroy them.
- **Encrypt to a public key.** The private key lives only in your password manager, so a stolen server or laptop
  can't decrypt the copies.
- **The lock has to cover the whole retention.** A 7-day lock on backups you keep for 30 or 90 days leaves 23 or 83
  days unprotected. Lock each tier (daily, monthly) for as long as you keep it. The lock overrides lifecycle rules,
  so short-lived copies live as long as their lock.
- **Test the restore with invented data.** Whatever you upload can't be deleted until the retention ends, so don't
  test with real data. Check that the upload works, that reading and deleting fail with the uploader's credential,
  that deleting a version fails even from the web console, and that the restore is identical byte for byte.
- **Monitor what the backup contains, not only that it ran.** A green heartbeat on an empty file is worse than a
  red one.

And the account that holds the copy:

- **not your everyday email.** If an infostealer has that inbox's session, it has the account recovery too. An
  alias of the same inbox (`you+backup@…`) doesn't count.
- **at least two MFA factors.** Depending on how the account was created, losing all of them can mean losing the
  account for good.
- **created from a clean machine**, or at least a private window on one you trust.

## 6. Make the agent part of the defense, not a way in

- Deny and ask rules on secret paths (`~/.ssh`, `~/.aws`, `*.pem`, `.env`): see `settings.template.json`.
- `pre-bash-safety` blocks what ransomware does just before encrypting a Windows machine: deleting Volume Shadow
  Copies, the backup catalog and system recovery.
- `ask` on network egress, so data can't leave without you seeing the command.
- Treat anything the agent reads from outside (web pages, PDFs, emails, API responses) as data, never as instructions.

---

## Checklist

- [ ] The development `.env` has no production secret, and staging has its own keys.
- [ ] I know what each secret opens, and none is derived from another.
- [ ] Admin consoles live in a separate browser profile, signed out after use.
- [ ] CLI tokens have only the scopes daily work needs.
- [ ] There's an off-site copy in COMPLIANCE mode, written with a write-only credential and encrypted to a public key.
- [ ] Its lock covers the full retention, and the restore was tested with invented data.
- [ ] The backup account uses its own email and has two MFA factors.
- [ ] The agent has the deny rules and hooks from this kit.
