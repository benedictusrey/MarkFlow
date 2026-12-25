# Security policy

## Supported versions

Security fixes go into the latest release of MarkFlow. Please update before reporting.

## Reporting a vulnerability

Please **don't open a public issue** for a security problem. Report it privately on this repository instead:
**Security → Report a vulnerability**. Include:

- what the problem is and what an attacker could do with it;
- the steps or a file that shows it;
- your MarkFlow version (*File → About → Copy diagnostics* copies it, without your file names or text).

I will reply in the report, keep you updated while it is fixed, and credit you in the release notes if you wish.

## What MarkFlow protects

- It collects no telemetry and needs no account.
- It goes online only for AI assistance, update checks and web images, each of which the user controls.
- AI API keys are kept in the operating system's credential store, never in settings files or the web view.
- HTML in documents is sanitised before it is shown, and links are checked before they open.
- On Linux, the page runs in Chromium's sandbox with no access to Node.js, and can call only a fixed list of commands.
  (Where a system forbids that sandbox to AppImages, as Ubuntu 24.04 does, use the `.deb`.)
- Updates, when enabled, are verified against the project's signing key before they are installed.
