In this stage, you'll implement attack-rule matching that blocks a matching
request or reports its match in log mode.

### Why block before forwarding?

Unescaped user input in HTML can run code in another user's browser: a
Cross-Site Scripting (XSS) attack. Rules can also match legitimate discussions of
HTML, so `log` mode lets you observe matches before enforcing them.

### Block an unsafe preview

The preview route deliberately interpolates a submitted comment into an HTML
document without escaping it. The tester first uses log mode with the
`xss-script` rule and sends:

```bash
curl --include http://127.0.0.1:8080/preview \
  -H 'Content-Type: text/plain' --data-binary '<script>alert(1)</script>'
```

The direct application and the log-mode firewall both return HTTP `200` with
`Content-Type: text/html; charset=utf-8` and:

```html
<!doctype html><title>Preview</title><div>Preview: <script>alert(1)</script></div>
```

Your log-mode response must also carry `X-WAF-Match: xss-script`, and the test
output shows the application received the request. The tester displays the
reflected script without executing it.

The tester restarts your firewall in block mode and repeats the request. Expect
HTTP `403`, `X-WAF-Match: xss-script`, and only:

```json
{ "error": { "rule": "xss-script" } }
```

The application must receive no request through the firewall. A clean preview
with body `Hello` must still return `200` with `Preview: Hello` in the HTML.

### Policy and inspection inputs

Read the file supplied by `--policy` at startup:

```json
{
  "mode": "block",
  "denylist": [
    { "id": "sql-union", "term": "union select" },
    { "id": "xss-script", "term": "<script" }
  ]
}
```

Inspect two inputs independently: the raw request target (path plus query) and
the request body interpreted as UTF-8 text. A match is a literal, case-sensitive
substring within either input. Do not combine their boundaries or decode percent
escapes yet.

- **Matching order:** Evaluate `denylist` rules in policy order. The first rule
  whose `term` appears in either inspection input wins, regardless of which
  input contains the match.
- **Defaults:** If `mode` is omitted, use `block`. If `denylist` is empty or
  omitted, this stage adds no rule matches. Keep the proxy behavior from earlier
  stages.

### Expected decisions

Report rule IDs so callers can understand decisions without receiving reflected
attack content or private request data:

| Situation                                  | Client result                                                  | Origin receives request? |
| ------------------------------------------ | -------------------------------------------------------------- | ------------------------ |
| Match in `block` mode                      | HTTP `403`, JSON error, `X-WAF-Match` set to the rule ID       | No                       |
| Match in `log` mode, forwarding succeeds   | Original origin response plus `X-WAF-Match` set to the rule ID | Yes, unchanged           |
| No match, forwarding succeeds              | Original origin response, without `X-WAF-Match`                | Yes, unchanged           |
| Forwarding fails                           | HTTP `502`, JSON error, `X-WAF-Match: origin_unavailable`      | Only if reachable        |

Add `X-WAF-Match` only to the client-facing response, never upstream.

Every firewall-generated error uses `Content-Type: application/json` and the
preview example's error shape, containing only the `error` object and its `rule`
field. JSON whitespace and escaping may vary. Both `error.rule` and `X-WAF-Match`
carry the matched rule ID for a `403`, and `origin_unavailable` for a forwarding
`502`. Never echo request content or let a clean request inherit an earlier
match.

### Tests

Run `codecrafters test`. The tester verifies that:

- The attack preview returns HTTP `200` in log mode and HTTP `403` with
  `{"error":{"rule":"xss-script"}}` in block mode. Both responses carry
  `X-WAF-Match: xss-script`, and only the log-mode request reaches the application.
- A clean preview returns HTTP `200` without inheriting an earlier match header.
- Rules match case-sensitively and follow policy order.

### Notes

- Supplied mode values are `block` or `log`. Rules have unique IDs and nonempty
  terms. The tester restarts your program when policy changes, so live reloading
  is unnecessary. Keep all earlier behavior working.
- Fixtures here contain valid UTF-8 text, and encoded spellings arrive in later
  stages. No persistent audit log is required.
- For a production rule-set perspective, see the
  [OWASP Core Rule Set](https://coreruleset.org/docs/).
