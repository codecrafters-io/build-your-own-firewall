In this stage, you'll implement response checks that withhold a response
exposing a protected pattern or exceeding the inspection limit.

### Why inspect responses before release?

A clean-looking request can trigger a response containing an internal secret
that request rules cannot catch, so inspect it before releasing it.

### Withhold a debug response

The application's `/debug` route returns HTTP `500` with a dummy internal key.
The tester sends the same request through your firewall with this policy:

```bash
curl --include http://127.0.0.1:8080/debug
```

The direct body is:

```json
{"debug":"INTERNAL_KEY_7F2A"}
```

The client must receive HTTP `403`, `X-WAF-Match: response_leak`, and only:

```json
{ "error": { "rule": "response_leak" } }
```

Neither the key nor the origin `X-Request-Id` may escape. Clean product search
still returns `200` with product results.

### Policy

Bound buffering by bytes: an inspected prefix could hide a secret. Add a
`response` object:

```json
{
  "response": {
    "max_bytes": 65536,
    "deny_patterns": ["INTERNAL_KEY_[A-Z0-9]+"]
  }
}
```

The regular-expression syntax matches the heuristic-signal subset. These
patterns are trusted policy, not client input.

### Expected behavior

For every origin response, including error statuses, read at most
`max_bytes + 1` body bytes before sending anything.

| Condition                     | Client result                                            |
| ----------------------------- | -------------------------------------------------------- |
| Body exceeds `max_bytes`      | HTTP `502`, `error.rule: "response_too_large"`           |
| Response is truncated         | HTTP `502`, `error.rule: "origin_unavailable"`           |
| A deny pattern matches        | HTTP `403`, `error.rule: "response_leak"`                |
| None of the above applies     | Original status, exact body bytes, and preserved headers |

Size takes precedence over pattern inspection. Search the body decoded as UTF-8,
replacing invalid bytes for inspection only. When the body is valid JSON, also
search each decoded string, including object keys, at every depth and across
duplicate-key values: escapes can hide a secret from raw-text matching.
Nonstandard constants such as `NaN` and `Infinity`, and malformed bodies, are
invalid JSON and take that raw-text path. Do not join strings or normalize,
percent-decode, or base64-decode content. An allowed response keeps its bytes,
even invalid UTF-8.

For either denial, send `Content-Type: application/json`, the matching
`X-WAF-Match`, and the standard error shape, with no origin bytes or headers,
including `X-Request-Id`, and no echo of the protected match.

Response checks remain enforced in `log` mode: a denial still blocks the
response and replaces any earlier log-mode `X-WAF-Match`. Preserve
request-detection diagnostics, including heuristic and ML scores, fired signals,
and detector status. Without `response`, retain earlier relay behavior. An
origin response whose body ends before its declared length is `502`
`origin_unavailable`, unless the size denial above already applies.

### Library behavior

**Python:** `json.loads` keeps only the last value for a repeated key, so use
`object_pairs_hook` to preserve every pair, including nested keys and values. A
body that fails parsing still gets a raw-text scan, so clean `NaN` passes
unchanged. See the
[JSON decoder documentation](https://docs.python.org/3.14/library/json.html#standard-compliance-and-interoperability).

**Go:** Unmarshalling into a map hides earlier duplicate-key values.
`json.Decoder.Token` exposes every decoded string. `json.Valid` checks the whole
body before token inspection, since one successful `Decode` does not rule out
trailing data. Scan raw text when validation fails. See the
[`encoding/json` documentation](https://pkg.go.dev/encoding/json).

### Tests

Run `codecrafters test`. The tester verifies that:

- The debug response above is withheld before any origin content escapes.
- Escaped values and keys, including `"\u0049NTERNAL_KEY_7F2A"`, and duplicate
  keys are caught after decoding.
- Nonstandard constants use raw-text fallback, and invalid UTF-8 is inspected.
- Oversized responses are withheld, and denials replace log-mode matches.
- Clean responses pass unchanged, including one with just `INTERNAL_`.

### Notes

- The application has already processed the request, and this does not undo it.
- Origin responses are uncompressed and relayed only after the whole body is
  read. Streaming inspection is out of scope, and patterns match only the forms
  above.
- The
  [OWASP CRS scoring overview](https://coreruleset.org/docs/2-how-crs-works/2-1-anomaly_scoring/)
  distinguishes request and response enforcement.
