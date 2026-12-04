#!/usr/bin/env python3
"""Build a public CoinGecko snapshot for Receipts Agent.

Reads the API key only from COINGECKO_API_KEY in CI, or fetches through a
local secure connector helper. The key is never written to disk.
"""
import json
import os
import subprocess
import sys
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "public" / "live-snapshot.json"
BASE = "https://pro-api.coingecko.com/api/v3"
INCLUDE = "base_token,quote_token,dex,network"


def api_get(path, params=None):
    key = os.environ.get("COINGECKO_API_KEY")
    if not key:
        raise RuntimeError("COINGECKO_API_KEY is not set")
    url = BASE + path
    if params:
        url += "?" + urllib.parse.urlencode(params)
    request = urllib.request.Request(url, headers={"Accept": "application/json", "x-cg-pro-api-key": key})
    with urllib.request.urlopen(request, timeout=30) as response:
        return json.loads(response.read().decode("utf-8"))


def helper_get(args):
    helper = os.environ.get("COINGECKO_CONNECTOR_HELPER")
    if not helper:
        raise RuntimeError("Set COINGECKO_API_KEY or COINGECKO_CONNECTOR_HELPER")
    result = subprocess.run([sys.executable, helper, *args], check=True, capture_output=True, text=True, timeout=60)
    return json.loads(result.stdout)


def fetch_pools(source):
    if os.environ.get("COINGECKO_API_KEY"):
        if source == "new":
            return api_get("/onchain/networks/solana/new_pools", {"include": INCLUDE, "page": 1})
        if source == "trending":
            return api_get("/onchain/networks/solana/trending_pools", {"include": INCLUDE, "page": 1, "duration": "24h"})
        return api_get("/onchain/pools/megafilter", {
            "networks": "solana", "include": INCLUDE, "page": 1,
            "sort": "pool_created_at_desc", "reserve_in_usd_min": 1000,
            "pool_created_hour_max": 720,
        })
    return helper_get(["pools", "--source", source, "--min-liquidity", "1000", "--max-age-hours", "720", "--page", "1"])


def fetch_token_info(address):
    if os.environ.get("COINGECKO_API_KEY"):
        return api_get(f"/onchain/networks/solana/tokens/{address}/info")
    return helper_get(["token-info", "--address", address])


def fetch_ohlcv(pool):
    if os.environ.get("COINGECKO_API_KEY"):
        return api_get(f"/onchain/networks/solana/pools/{pool}/ohlcv/minute",
                       {"aggregate": 15, "limit": 96, "currency": "usd", "token": "base"})
    return helper_get(["ohlcv", "--pool", pool])


def included_map(payload):
    return {item.get("id"): item for item in payload.get("included", []) if isinstance(item, dict)}


def base_token_address(row, included):
    ref = (((row.get("relationships") or {}).get("base_token") or {}).get("data") or {})
    return ((included.get(ref.get("id")) or {}).get("attributes") or {}).get("address")


def number(value):
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def main():
    sources = {name: fetch_pools(name) for name in ("megafilter", "new", "trending")}
    token_reserve, pool_rows = {}, []
    for payload in sources.values():
        included = included_map(payload)
        for row in payload.get("data", []):
            pool_rows.append(row)
            address = base_token_address(row, included)
            reserve = number((row.get("attributes") or {}).get("reserve_in_usd")) or 0
            if address:
                token_reserve[address] = max(token_reserve.get(address, 0), reserve)
    token_addresses = [address for address, _ in sorted(token_reserve.items(), key=lambda item: item[1], reverse=True)]

    token_info = {}
    for address in token_addresses[:24]:
        try:
            attrs = ((fetch_token_info(address).get("data") or {}).get("attributes") or {})
            if attrs:
                token_info[address] = attrs
        except Exception as error:
            print(f"token-info skipped for {address}: {error}", file=sys.stderr)

    ohlcv, seen = {}, set()
    for row in sorted(pool_rows, key=lambda r: number((r.get("attributes") or {}).get("reserve_in_usd")) or 0, reverse=True):
        address = (row.get("attributes") or {}).get("address")
        if not address or address in seen:
            continue
        seen.add(address)
        if len(ohlcv) >= 16:
            break
        try:
            candles = (((fetch_ohlcv(address).get("data") or {}).get("attributes") or {}).get("ohlcv_list") or [])
            if candles:
                ohlcv[address] = candles
        except Exception as error:
            print(f"ohlcv skipped for {address}: {error}", file=sys.stderr)

    snapshot = {
        "generated_at": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        "network": "solana",
        "source": "CoinGecko Onchain API",
        "refresh_cadence_minutes": 30,
        "sources": sources,
        "token_info": token_info,
        "ohlcv": ohlcv,
        "method_note": "Near-live public snapshot. Local live mode can investigate any Solana token address with the user's own CoinGecko key.",
    }
    OUT.write_text(json.dumps(snapshot, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"Wrote {OUT} at {snapshot['generated_at']} ({len(token_info)} token-info, {len(ohlcv)} ohlcv)")


if __name__ == "__main__":
    main()
