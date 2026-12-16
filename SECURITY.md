# Security Policy

## Supported versions

Only the latest minor release gets security fixes. Older minor releases do not.

## Threat model

The board has no login. Anyone who can reach it can read fleet data and submit confirmed answers. It is built for a trusted private network. Do not expose it to an untrusted network.

## Report a vulnerability

Do not open a public issue for a security flaw.

1. Open the repository's **Security** tab.
2. Select **Report a vulnerability**.
3. Fill in the private advisory form.

Only the maintainers can read a private report.

## What to include

- The version or commit you tested.
- The steps to reproduce the flaw.
- The effect you expect an attacker to get.
- The network setup that is needed, such as the host or port the board listens on.

Do not include real fleet data, secrets, tokens or private host names. Replace them with placeholders.
