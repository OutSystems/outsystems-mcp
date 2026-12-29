---
description: >-
  Send feedback on Legacy Modernization to OutSystems: a problem with an extraction, a design or a build, an idea, or what worked. Sends your message and, if you agree, the ids of the run. Never your legacy source, specs, files or conversation. You see exactly what goes out before it is sent.
argument-hint: optional feedback text (leave empty to be asked)
---

# /legacy-modernization:feedback

Send the user's feedback on Legacy Modernization to OutSystems, as text.

**Never sent:** the legacy source, the specs, the conversation, or any other files,
whole or in part. There is no attachment step. If the user asks to attach something,
say this command sends text only, and that their OutSystems contact can arrange how to
share files.

Run this only when the user types it or asks to give feedback on Legacy Modernization.
Don't offer it on your own.

## Before anything else: access

Legacy modernization is in limited availability. Sign in to the OutSystems MCP (see
the plugin README's
[Authorize before you run](../README.md#authorize-before-you-run)) and read its tool
list. If `modernize_session_start` isn't listed, tell the user, word for word:
*"Legacy modernization is in limited availability and isn't enabled for your tenant yet. Contact OutSystems if you'd like access."* Then stop.

## User input

```text
$ARGUMENTS
```

## Step 1: the message

- **Text was given:** use it as the message and pick the category that fits, `bug-report`
  when unsure.
- **Nothing was given:** ask for the category, with the host's question tool if it has
  one: bug report (`bug-report`), feature request (`feature-request`), something worked
  well (`thumbs-up`), something felt off (`thumbs-down`). Then ask for the message.

For a bug report that doesn't already say so, ask once what they expected instead.

Keep the user's own words. Replace each of these with `[redacted]`, and tell the user
what you replaced: passwords, keys, tokens and signed links; names, email addresses and
phone numbers; code; and text copied from the legacy source, the specs or this
conversation. If the message only makes sense with one of those, ask the user to put it
in general terms.

## Step 2: the run details, optional

When the feedback is about a particular run, these ids let OutSystems find it. Take them
from this conversation only, leave out what you don't have, and never guess one:

| Key | What it is |
|---|---|
| `extraction_id` | the extraction |
| `app_key` | the app that was built or edited |
| `mentor_session_id` | the Mentor session |
| `publication_key` | the publish |
| `step` | the workflow step or tool that failed |
| `error_code` | the error's code only, never the error's text, which can quote the source |
| `stack` | the legacy stack, for example `cobol` |
| `plugin_version` | `version` in `${CLAUDE_PLUGIN_ROOT}/.claude-plugin/plugin.json`; leave it out when that path isn't set |

Add no other key. For general feedback, skip this step.

## Step 3: show it and ask

Show the exact category, message and run details you would send, then this text:

> This goes to OutSystems so the team can act on it. OutSystems also records your tenant,
> your user and your latest Mentor session, from your sign-in. Your legacy source, specs,
> files and conversation are not sent.

Ask, with these choices:

- **Yes, send it to OutSystems**
- **Yes, without the run details** (only when there are any)
- **No, don't send anything**

The user can also change the message: show the new version and ask again. Anything that
isn't a clear yes means no: send nothing, say so, and stop. Typing the command, with or
without text, is not a yes.

## Step 4: send it

Call `submit_feedback` once, with exactly what the user approved:

- `name`: `user_feedback`
- `value`: the category
- `rationale`: `[Legacy Migration] ` followed by the message. The limit is 4096 bytes:
  when it is longer, shorten it with the user before Step 3.
- `experiment_id`: `legacy-migration`
- `agent_context`: the approved run details as a JSON string, at most 2048 bytes. Leave
  it out when there are none.

Don't pass the tool's own `mentor_session_id` argument: the server drops an id it can't
verify, and its own link to the session with it.

Then tell the user what happened:

- **`accepted`:** "Thanks, your feedback was sent to OutSystems."
- **`not_configured`:** it was not recorded, because feedback isn't set up on this
  environment. Suggest sharing it with their OutSystems contact.
- **An error:** it couldn't be confirmed, and part of it may already be recorded. Send it
  again only if the user asks.

Never retry on your own.
