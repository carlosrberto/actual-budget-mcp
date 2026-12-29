{{- /* A doc as Markdown, for AI agents: the file's own text, with its links
pointing to the other docs' Markdown. scripts/website-check.ts checks them. */ -}}
# {{ .Title | safeHTML }}

{{ $page := . }}
{{- $text := .RawContent }}
{{- range (findRESubmatch `\]\(([^)\s]+)\)` $text) | uniq }}
  {{- $to := partial "func/markdown-link.html" (dict "page" $page "to" (index . 1)) }}
  {{- $text = replace $text (index . 0) (printf "](%s)" $to) }}
{{- end }}
{{- strings.TrimSpace $text | safeHTML }}
