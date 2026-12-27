# Security

## Report a problem

Please report security problems privately, not in a public issue. Open the [Security tab](https://github.com/sentinel-intelligence-labs/sentinel-studio/security/advisories/new) of this repository and choose **Report a vulnerability**. Only the maintainers can see the report.

Tell us what you did, what happened, and the Studio version (shown in **Help → Updates**). Leave out real API keys and personal data.

## Supported versions

Fixes go into the latest release. Studio updates itself, and checks each release's signature before it installs.

## What is in scope

- Reaching Studio, its saved keys or its files from another website, another computer or a deployed agent.
- An agent acting without the approval its settings require.
- Code leaving the Python sandbox.
- Installing an update or a library item that was changed on the way.

Agents can make mistakes and can be misled by what they read. An agent that does something its settings allow is not a vulnerability by itself, but a way around those settings is.
