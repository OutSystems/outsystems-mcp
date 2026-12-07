# OutSystems - Design to App (Beta)

Build a draft OutSystems Developer Cloud (ODC) app from a design with Claude Code: a Figma URL, a screenshot, an HTML mockup, or front-end code. The `outsystems-design-to-app` skill turns the design into a spec, has your tenant's Mentor build the app in two batches, publishes it after you confirm, and then compares the running app with the design.

Beta Features can change or be discontinued; terms: https://www.outsystems.com/legal/beta-features-agreement

## Install

This plugin needs the `outsystems` plugin, which carries the main OutSystems skill and sets up your tenant's MCP server. Install that one first, from this repository's marketplace or from the Claude plugin directory. Then add this one from this repository's marketplace, which the directory does not list:

```bash
claude plugin marketplace add OutSystems/outsystems-mcp
claude plugin install outsystems-design-to-app@outsystems
```

Skip the first command when `claude plugin marketplace list` already shows `outsystems`.

Until version 1.16.1 the skill shipped inside the `outsystems` plugin. Since 2.0.0 it is a plugin of its own, which keeps the `outsystems` plugin within the Claude plugin directory's size limit. Both plugins carry the same version; update this one with `claude plugin update outsystems-design-to-app@outsystems` after `claude plugin marketplace update outsystems`.

## What it does

The skill runs no script. It asks before it creates an app and before every publish. The agent sends the design, the spec it writes from it and the sample data to your tenant's Mentor, uploading the design's screenshots and source files, and the screenshots and defect notes of its fix pass, as Mentor attachments; reads Figma frames through your own Figma MCP server when the source is a Figma URL; keeps its build files in a `design-to-app` folder in your workspace; and, after a publish, opens the published app (or a URL you give it) in a local browser to compare it with the design, asking you to sign in when the screen needs it. The apps it builds include a sample-data timer (`BootstrapTimer`) that runs on every publish, deployment and automatic patch, in whichever stage the app is in, and refills any empty sample-data table; the skill says so at the end of each build and offers to remove it. Privacy: https://www.outsystems.com/legal/terms-of-use/privacy-statement The README of the repository, https://github.com/OutSystems/outsystems-mcp#beta-skills, describes what the apps it builds include, and how to remove the sample-data timer.
