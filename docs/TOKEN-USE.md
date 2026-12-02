# Token use: Chrome MCP Bridge and screenshot-based computer use

Use `browser_snapshot` for visible text and controls. If the task only needs buttons, links, or form fields, use `browser_snapshot` with `mode: "controls"`. It skips the page text and still returns references for actions. Use `browser_screenshot` when you need visual layout, charts, or canvas content.

A text snapshot can reduce model input when a task would otherwise require screenshots. A full snapshot of a long page can exceed the cost of a single screenshot. Some browser-use tools already return structured text, so their costs can be similar to a text-first MCP tool. [OpenAI computer use](https://developers.openai.com/api/docs/guides/tools-computer-use)

## Measured example

Three runs of Chrome for Testing at 1,280 × 720. The two text columns count the payload returned by the actual MCP tool. The screenshot column uses the published image-token formula.

| Fixture | Full text snapshot | Controls only | Screenshot estimate |
| --- | ---: | ---: | ---: |
| Simple form | 248–260 | 217–238 | 1,104 |
| Same form on a 48-row dashboard | 2,069–2,076 | 215–230 | 1,104 |

Controls-only output used around 78–81% fewer input tokens than one screenshot for these fixtures. Random element references cause small differences between runs.

## Reproduce the comparison

The browser test can save the actual MCP text payload and screenshot dimensions from two synthetic pages. Both pages use the same form, with an additional table on the dense page. No model API call is required.

```sh
pnpm build
pnpm exec playwright install chromium
CHROME_MCP_BENCHMARK_FILE=/tmp/bridge-observations.json pnpm test:browser
```

Tokenize each captured text payload once with [OpenAI tiktoken](https://github.com/openai/tiktoken) and `o200k_base`. For a 1,280 × 720 image with `gpt-5.6-sol` and original detail, use `ceil(1280/32) × ceil(720/32) × 1.2 = 1,104` estimated image input tokens. [OpenAI image input rules](https://developers.openai.com/api/docs/guides/images-vision#calculating-costs)

These are input estimates per observation. They exclude tool definitions, call arguments, message framing, retained history, reasoning, model output, and caching. The host decides how to represent tool responses to the model, including whether it uses the MCP text or structured result. This comparison does not measure the total token usage or completion rate of an AI session.
