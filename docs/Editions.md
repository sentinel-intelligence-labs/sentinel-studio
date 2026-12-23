# Editions

Sentinel Studio comes in three editions. Desktop is free and open source. Team and Enterprise are paid subscriptions from Sentinel Intelligence.

## What is in each edition

| | Desktop (free) | Team | Enterprise |
|---|---|---|---|
| Build, test and run agents, with templates | ✓ | ✓ | ✓ |
| On-device models, and any AI provider with your own key | ✓ | ✓ | ✓ |
| Put agents online with the agent server package, with sign-in, tracing and spending limits | ✓ | ✓ | ✓ |
| Basic safety (below) | ✓ | ✓ | ✓ |
| Team server: accounts, builder and reviewer roles, reviewed releases | | ✓ | ✓ |
| Sign in to Studio with a company account, shared projects, viewer role | | planned | planned |
| Team safety (below) | | planned | planned |
| Full safety and security (below) | | | planned |
| A license key that works without internet | | | planned |

**Basic safety**, in every edition: a person approves before an agent changes data or sends anything. Agents use only the tools and websites you allow. Code an agent writes runs in a sandbox. Skills and tools an agent creates need approval. A mode keeps all data on your computer. AI keys are stored encrypted.

**Team safety** adds attack tests (one click tries to trick an agent with hidden instructions and tool misuse, and reports what got through), a log of every action and who approved it, a safety check before an agent goes online, and alerts when an agent is blocked often or spends too much.

**Full safety and security** adds company rules for which models, providers and tools agents may use, hiding of personal data before it reaches an AI provider, an action log kept for years and exported for auditors, and a connection to Sentinel Live and Sentinel Guard.

## Licenses

This repository is under the [Apache License 2.0](../LICENSE). The paid features are Sentinel Studio Pro, a separate package under a commercial license that comes with a Team or Enterprise subscription.

## How the code is split

Paid features live in a separate private package, so the open code never contains them:

1. **The pro folder.** Customers install Sentinel Studio Pro into a `pro` folder next to `server.js`. The team edition starts with `node pro/start-team.cjs`. Without the folder, Studio runs as Desktop with no missing pieces or reminders.
2. **Extension points.** The open code gets small, documented hooks that the package plugs into, and that anyone else can use too:
   - wrapping incoming requests, for sign-in (the team edition already works this way, in front of `server.js`);
   - an event for every tool call, approval and model call, for the action log and alerts;
   - checks before an agent is deployed, for the safety check;
   - a check before each model or tool call, for company rules and hiding personal data.
3. **License key.** The private package checks a signed license file (customer, edition, number of servers, end date) on the server itself, with no internet needed. The open code has no license check.

Basic safety stays in the open code for good.
