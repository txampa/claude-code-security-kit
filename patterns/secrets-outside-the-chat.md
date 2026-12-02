# 🤫 Secrets that never pass through the chat

Whatever you paste into a conversation with your agent stays there: in the session transcript on disk (Claude Code
keeps them as `.jsonl` files under `~/.claude/projects/`), in what is sent to the model, in compaction summaries,
maybe in a memory file the agent writes later. And the agent never needs to *see* a secret to put it where it
belongs. It needs to hand you the right command.

The flow that works:

```
password manager → clipboard → the CLI's stdin → the server
                                                    ↓
                     the agent checks a fingerprint, never the value
```

---

## 1. The value goes in through stdin, never as an argument

An argument (`--value sk-…`) ends up in your shell history, in the process list and, if the agent typed it, in the
transcript. Most deploy CLIs can read a value from stdin; check yours with `--help`. With the GitHub CLI:

```powershell
# PowerShell: copy the secret from your password manager, then
Get-Clipboard | gh secret set API_KEY
```

```bash
# Git Bash on Windows: /dev/clipboard · macOS: pbpaste · Linux: xclip -o -selection clipboard
cat /dev/clipboard | gh secret set API_KEY
```

`gh` strips the trailing newline the pipe adds, and run by hand in a terminal (`gh secret set API_KEY`) it asks for
the value with a masked prompt instead. Other CLIs differ: the fingerprint check below tells you what was stored.

If the value already exists somewhere local (a `.env`), send it from there instead of asking the human to paste it
again.

## 2. One command per environment, and don't touch the clipboard in between

The incident: three commands, one per environment, run one after another with the key in the clipboard. By the
third one the clipboard was empty. Production got an **empty** variable and redeployed with it; it was fixed by
sending the value from the local `.env` instead. Since then:

- one line per environment, so you see each one succeed;
- nothing else copied in between;
- a check after the last one, below.

## 3. Check by fingerprint, not by looking

Compare *length + 8 characters of SHA-256* at the source and at the destination. Nobody sees the value, so the
agent can run the check itself. [`tools/fingerprint.mjs`](../tools/fingerprint.mjs) does it the same way in every
shell (it removes the BOM, CRLF and trailing newline that pipes add, and the quotes in a `.env`):

```powershell
Get-Clipboard | node tools/fingerprint.mjs --prefix sk-     # source: what you copied
node tools/fingerprint.mjs --key API_KEY .env               # source: a dotenv file
<command that lists the server's variables as KEY=value> | node tools/fingerprint.mjs --key API_KEY
```

```
length=108 sha256=3f9a1c07 prefix=ok
```

It exits with `1` and says `EMPTY` when there's nothing there, which is exactly the incident above. It prints the
same 8 characters as `printf %s "$v" | sha256sum | cut -c1-8`.

> 32 bits of a hash reveal nothing useful about a random API key. For a short password a human chose, they could
> be brute-forced: compare the length only.

## 4. Never paste a key into the terminal

The incident: a private key was copied from a text editor and pasted into PowerShell. Each of its 49 lines ran as a
command, and PSReadLine saved all of them to its history file
(`(Get-PSReadLineOption).HistorySavePath`). The key had to be thrown away, the lines removed from the history and a
new key generated.

When a key has to go through the terminal, for example to generate one, wrap the steps in a script block. PowerShell
parses `& { … }` whole before running it, so it behaves as one command even if it's pasted line by line. That also
fixes a second trap: in a pasted block *without* `& { }`, `Read-Host` takes the **next pasted line** as its answer.

```powershell
& {
  $file = Join-Path $env:TEMP 'new-key.pem'
  # … generate the key pair into $file …
  Get-Content -Raw $file | Set-Clipboard
  Remove-Item $file
  Read-Host 'The private key is in the clipboard. Save it in your password manager, then press Enter'
  Set-Clipboard -Value 'cleared'
}
```

If Windows clipboard history (Win + V) is on, it keeps a copy of everything you copy. Delete the entry there, or turn
the history off.

## 5. Your tools must not print secrets either

- **Hooks:** the first version of this kit's secret scanner printed the secret it had found, so the value landed
  in the transcript anyway. Now it prints the label and a count.
- **Your scripts:** an error like ``throw new Error(`can't connect to ${url}`)`` puts the database password in the
  log and in front of the agent. Print the host, never the connection string. A script that opens a tunnel or
  rotates a password should say "done", not the password.
- **`.env` files:** don't let the agent edit them. It gives you the exact lines and you add them.

## 6. If it went through the chat or the terminal, it's burned

Rotate it. Don't argue about whether the transcript "really" counts. A rotation takes five minutes, and finding out
later that it counted takes much longer.
