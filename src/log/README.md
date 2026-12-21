# log

The server's log: JSON lines on stderr (stdout is MCP over stdio).
An entry has typed fields only (level, event, tool, outcome, code,
duration, a fixed message), so there is no field for a tool's
arguments, its answer, a token or an Actual credential. The log is
passed in to the code that writes it (`Log`), never imported as a
singleton; tests hand in their own.
