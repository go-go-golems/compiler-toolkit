# Analyze another transcript

From this directory, use Python 3.11+, go-minitrace with Claude Code explicit-source support, and a CTK-style Markdown index or one or more native Claude Code JSONL paths.

```sh
python3 analyze.py /path/to/index.md --out /tmp/activity.json
python3 analyze.py /path/to/session.jsonl /path/to/agent-child.jsonl --out /tmp/activity.json
```

Open the ticket's dashboard.html and select the JSON file. Everything runs locally. To regenerate the standalone page after changing the UI, run:

```sh
pnpm install --ignore-workspace --frozen-lockfile
pnpm run build
python3 render.py /tmp/activity.json ../dashboard.html
python3 -m unittest test_analysis
```

Each entry contains a session ID, task title, classified calls and observed gate verdict lines. Search by task title, session ID, test filename, workspace or suite. Expand a call for its original tool ID and turn. For deeper local queries, retain the private converted archives:

```sh
go-minitrace convert claude-code --source-session /path/to/session.jsonl --no-subagents --output-dir /tmp/my-archives
go-minitrace query run --archive-glob '/tmp/my-archives/active/*/*.minitrace.json' --sql-file calls.sql --output json
```

SQL results can contain private shell input and output. Only derived fields enter the dashboard. Source list deduplication compares SHA-256. Shared call IDs across resumed sessions count once, in archive filename order. Index titles supply task context. Counts cover the current files and include the Game Boy lab sessions in the index.
