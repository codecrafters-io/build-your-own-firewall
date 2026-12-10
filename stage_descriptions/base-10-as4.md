In this stage, you'll withhold responses that expose a protected pattern or
exceed the inspection limit.

### Why inspect responses before release?

A clean-looking request can trigger a response containing an internal secret
that request rules cannot catch, so inspect it before releasing anything.

### Withhold a debug response

The application's `/debug` route returns HTTP `500` with a dummy internal key.
The tester sends the same request through your firewall with the policy below:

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

Neither the key nor the origin `X-Request-Id` may escape. A clean product
search must still return `200` with product results.

### Policy

Bound buffering by bytes: an inspected prefix could hide a secret in the
unchecked remainder. Add an optional `response` object:

```json
{
  "response": {
    "max_bytes": 65536,
    "deny_patterns": ["INTERNAL_KEY_[A-Z0-9]+"]
  }
}
```

The regular-expression syntax matches the heuristic-signal subset. These
patterns are trusted policy, so clients and origins cannot supply them.

### Expected behavior

For every origin response, including error statuses, read no more than
`max_bytes + 1` body bytes before sending anything.

| Condition                 | Client result                                            |
| ------------------------- | -------------------------------------------------------- |
| Body exceeds `max_bytes`  | HTTP `502`, `error.rule: "response_too_large"`           |
| A deny pattern matches    | HTTP `403`, `error.rule: "response_leak"`                |
| Response is incomplete    | HTTP `502`, `error.rule: "origin_unavailable"`           |
| None of the above applies | Original status, exact body bytes, and preserved headers |

Size takes precedence over pattern inspection. Search the body decoded as UTF-8,
replacing invalid bytes for inspection only. When the body is valid JSON, also
search each decoded string, including object keys, at every depth and across
duplicate-key values: escapes can hide a secret from raw-text matching.
Nonstandard constants such as `NaN` and `Infinity`, and malformed bodies, are
invalid JSON and take that raw-text path. Do not join strings or normalize,
percent-decode, or base64-decode content. An allowed response keeps its original
bytes, including invalid UTF-8.

For either denial, send `Content-Type: application/json`, the matching
`X-WAF-Match`, and the standard error shape. Release no origin bytes or headers,
including `X-Request-Id`, and never echo the protected match.

Response checks remain enforced when `mode` is `log`: a denial still blocks the
response and replaces any earlier log-mode `X-WAF-Match`. Preserve
request-detection diagnostics, including heuristic and ML scores, fired signals,
and detector status. Without `response`, retain earlier relay behavior. An
incomplete origin response is `502` `origin_unavailable` at any size.

### Library behavior

**Python:** `json.loads` keeps only the last value for a repeated key, so use
`object_pairs_hook` to preserve every pair, including nested keys and values. A
body that fails parsing still gets a raw-text scan, so a clean `NaN` response
passes unchanged. See the
[JSON decoder documentation](https://docs.python.org/3.14/library/json.html#standard-compliance-and-interoperability).

**Go:** Unmarshalling into a map hides earlier duplicate-key values.
`json.Decoder.Token` exposes every decoded string. `json.Valid` checks the whole
body before token inspection, and one successful `Decode` does not rule out
trailing data. Keep raw-text inspection when validation fails. See the
[`encoding/json` documentation](https://pkg.go.dev/encoding/json).

### Tests

Run `codecrafters test`. The tester verifies that:

- The debug response above is withheld before any origin content escapes.
- Escaped JSON values and keys, including `"\u0049NTERNAL_KEY_7F2A"`, and
  duplicate-key values are caught after decoding.
- Nonstandard constants use raw-text fallback, and invalid UTF-8 is inspected.
- Oversized responses are withheld, and denials replace log-mode matches.
- Clean responses pass unchanged, including a body with just `INTERNAL_`.

### Notes

- The application has already processed the request, and this check does not
  undo that.
- Responses here are complete and uncompressed, so streaming inspection is an
  extension. Patterns match only the representations listed above.
- The
  [OWASP CRS scoring overview](https://coreruleset.org/docs/2-how-crs-works/2-1-anomaly_scoring/)
  distinguishes request and response enforcement.
