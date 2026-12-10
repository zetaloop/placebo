# Placebo

An agent spam filter. Placebo gives the agent a `highlight` tool for the kinds of remarks you configure, and your rules decide what becomes of them.

## Install

| Host                                                                | Command                                                                                     | Setup                                                                                                                         |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| [Pi](https://github.com/earendil-works/pi)                          | `pi install npm:@zetaloop/placebo`                                                          |                                                                                                                               |
| [Oh My Pi](https://github.com/can1357/oh-my-pi)                     | `omp plugin install @zetaloop/placebo`                                                      |                                                                                                                               |
| [OpenCode](https://github.com/anomalyco/opencode)                   | `opencode plugin add @zetaloop/placebo`                                                     |                                                                                                                               |
| [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) | `dsh plugin --profile desktop add @zetaloop/placebo`                                        | Pass the profile you run, such as `desktop` or `web`.                                                                         |
| [Codex](https://github.com/openai/codex)                            | `codex plugin marketplace add zetaloop/placebo`<br>`codex plugin add placebo@placebo`       | Enable Placebo in `/hooks`.                                                                                                   |
| [Claude Code](https://code.claude.com)                              | `claude plugin marketplace add zetaloop/placebo`<br>`claude plugin install placebo@placebo` |                                                                                                                               |
| MCP                                                                 | `pnpm add -g @zetaloop/placebo`                                                             | Run `placebo` as a stdio server. For ChatGPT, serve `placebo chatgpt` through [otunnel](https://github.com/zetaloop/otunnel). |

## Configuration

Create `~/.config/placebo/config.json` (or `$XDG_CONFIG_HOME/placebo/config.json`):

```json
{
	"categories": {
		"self_report": {
			"description": "Unsolicited process notes or unchanged state, such as 'I'll recheck both branches' or 'No new dependencies.'",
			"display": "aside"
		},
		"precaution": {
			"description": "Qualifications preempting an unstated claim, such as 'That alone doesn't prove which branch caused it.'",
			"display": "cite"
		},
		"evaluation": {
			"description": "Praise, ratings, or reassurance without reasons, such as 'That's a key distinction' or 'concise and versatile.'",
			"display": "aside",
			"response": "Back claims with concrete reasons."
		},
		"unfinished": {
			"description": "Stopping with an offer or next step for work already requested, such as 'I can compare the source files if you'd like.'",
			"display": "reject",
			"mask": true,
			"message": "Continue the task. Ask only when you need a decision from the reader."
		}
	},
	"pi": {
		"afterTools": ["ask_user"],
		"categories": {
			"evaluation": {
				"model": "anthropic/claude-sonnet-4-6",
				"rewind": true
			}
		}
	}
}
```

| Setting           | Effect                                                                                                                                                                                                                 | Hosts                                                                                                    |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `display`         | `aside` keeps the passage in the tool call. `cite` leaves a marker at its position in the reply's Markdown source. `reject` declines the passage. `echo` hands the passage back, and `{ "text": "…" }` a fixed string. | All                                                                                                      |
| `response`        | Feedback returned with that item.                                                                                                                                                                                      | All                                                                                                      |
| `mask`            | From the next request on, the model no longer sees the item or its result.                                                                                                                                             | Pi, OMP, OpenCode                                                                                        |
| `message`         | A message added to the context after `highlight` runs. A string goes through the host's usual channel; `{ "role": "…", "content": "…" }` picks a role, where `system` and `developer` mean the same.                   | Pi, OMP, OpenCode: any role<br>Claude Code, Codex: string, `system` / `developer`<br>DSH: string, `user` |
| `model`, `rewind` | `model` switches to `provider/model-id`. `rewind` retries the triggering reply from the preceding conversation state.                                                                                                  | Pi, OMP, OpenCode                                                                                        |

`afterTools` prompts the agent to call `highlight` after the listed tools run. Host sections (`pi`, `omp`, `opencode`, `dsh`, `codex`, `claude`, `chatgpt`) can add their own categories, override individual fields, or remove a category or field with `null`.

To rewind on a standalone OpenCode server, give Placebo its URL in `opencode.json`, with Basic Auth credentials if the server requires them:

```json
{
	"plugins": [
		{
			"package": "@zetaloop/placebo",
			"options": { "server": "http://127.0.0.1:4096" }
		}
	]
}
```
