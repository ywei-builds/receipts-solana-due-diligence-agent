#!/usr/bin/env python3
"""Local live server for Receipts Agent.

Serves the static demo and, when COINGECKO_API_KEY is set, builds a fresh
snapshot-shaped bundle for any Solana token address. The key stays server-side.
"""
from __future__ import annotations

import json
import os
import re
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent
PUBLIC = ROOT / "public"
ADDRESS = re.compile(r"^[1-9A-HJ-NP-Za-km-z]{32,44}$")
INCLUDE = "base_token,quote_token,dex,network"


def load_dotenv():
    env_file = ROOT / ".env"
    if not env_file.exists():
        return
    for raw in env_file.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if line and not line.startswith("#") and "=" in line:
            key, value = line.split("=", 1)
            os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))


load_dotenv()


def api_get(path, params=None):
    key = os.environ.get("COINGECKO_API_KEY", "").strip()
    if not key:
        raise RuntimeError("COINGECKO_API_KEY is not configured")
    plan = os.environ.get("COINGECKO_API_PLAN", "analyst").lower()
    base = "https://api.coingecko.com/api/v3" if plan == "demo" else "https://pro-api.coingecko.com/api/v3"
    header = "x-cg-demo-api-key" if plan == "demo" else "x-cg-pro-api-key"
    url = base + path
    if params:
        url += "?" + urllib.parse.urlencode(params)
    request = urllib.request.Request(url, headers={"Accept": "application/json", header: key})
    with urllib.request.urlopen(request, timeout=25) as response:
        return json.loads(response.read().decode("utf-8"))


def live_bundle(address):
    token_pools = api_get(f"/onchain/networks/solana/tokens/{address}/pools", {"include": INCLUDE, "page": 1})
    trending = api_get("/onchain/networks/solana/trending_pools", {"include": INCLUDE, "page": 1, "duration": "24h"})
    info_payload = api_get(f"/onchain/networks/solana/tokens/{address}/info")
    info = ((info_payload.get("data") or {}).get("attributes") or {})
    rows = token_pools.get("data") or []
    deepest = max(rows, key=lambda row: float((row.get("attributes") or {}).get("reserve_in_usd") or 0), default=None)
    ohlcv = {}
    if deepest:
        pool = (deepest.get("attributes") or {}).get("address")
        if pool:
            payload = api_get(f"/onchain/networks/solana/pools/{pool}/ohlcv/minute",
                              {"aggregate": 15, "limit": 96, "currency": "usd", "token": "base"})
            candles = (((payload.get("data") or {}).get("attributes") or {}).get("ohlcv_list") or [])
            if candles:
                ohlcv[pool] = candles
    return {
        "generated_at": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        "network": "solana",
        "source": "CoinGecko Onchain API (local live mode)",
        "sources": {"token_pools": token_pools, "trending": trending},
        "token_info": {address: info} if info else {},
        "ohlcv": ohlcv,
    }


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(PUBLIC), **kwargs)

    def send_json(self, status, payload):
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):  # noqa: N802
        parsed = urllib.parse.urlparse(self.path)
        query = {key: values[0] for key, values in urllib.parse.parse_qs(parsed.query).items()}
        if parsed.path == "/api/status":
            self.send_json(200, {"live": bool(os.environ.get("COINGECKO_API_KEY")), "network": "solana"})
            return
        if parsed.path == "/api/live-bundle":
            address = query.get("address", "")
            if not ADDRESS.fullmatch(address):
                self.send_json(400, {"error": "Invalid Solana token address"})
                return
            try:
                self.send_json(200, live_bundle(address))
            except urllib.error.HTTPError as error:
                self.send_json(error.code, {"error": "CoinGecko request failed"})
            except Exception as error:
                self.send_json(502, {"error": str(error)})
            return
        if parsed.path.startswith("/api/"):
            self.send_json(404, {"error": "Unknown API route"})
            return
        super().do_GET()


if __name__ == "__main__":
    port = int(os.environ.get("PORT", "4174"))
    print(f"Receipts Agent: http://127.0.0.1:{port}")
    print("Live mode" if os.environ.get("COINGECKO_API_KEY") else "Snapshot mode (set COINGECKO_API_KEY for any-address live mode)")
    ThreadingHTTPServer(("127.0.0.1", port), Handler).serve_forever()
