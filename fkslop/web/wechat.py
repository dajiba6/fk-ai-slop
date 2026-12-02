"""WeChat JS-SDK signatures, so pages opened inside WeChat share as a card with our title, summary and cover.

access_token and jsapi_ticket live two hours and their APIs are rate limited, so both are cached in memory.
Requests go out directly: the official account's IP whitelist must contain this machine's address, not a proxy's.
"""
import hashlib
import secrets
import threading
import time

import httpx

from fkslop import config

API = "https://api.weixin.qq.com/cgi-bin"
_lock = threading.Lock()
_cache = {}


def enabled():
    return bool(config.WX_APPID and config.WX_SECRET)


def _client():
    transport = httpx.HTTPTransport(local_address="0.0.0.0") if config.FORCE_IPV4 else None
    return httpx.Client(trust_env=False, transport=transport, timeout=15)


def _checked(response):
    response.raise_for_status()
    data = response.json()
    if data.get("errcode"):
        raise RuntimeError(f"微信接口错误 {data['errcode']}：{data.get('errmsg')}")
    return data


def _ticket():
    with _lock:
        cached = _cache.get("ticket")
        if cached and cached[1] > time.time():
            return cached[0]
        with _client() as client:
            token = _checked(client.post(f"{API}/stable_token", json={
                "grant_type": "client_credential", "appid": config.WX_APPID, "secret": config.WX_SECRET}))
            ticket = _checked(client.get(f"{API}/ticket/getticket",
                                         params={"access_token": token["access_token"], "type": "jsapi"}))
        _cache["ticket"] = (ticket["ticket"], time.time() + ticket.get("expires_in", 7200) - 300)
        return ticket["ticket"]


def sign(url):
    nonce = secrets.token_hex(8)
    timestamp = int(time.time())
    raw = f"jsapi_ticket={_ticket()}&noncestr={nonce}&timestamp={timestamp}&url={url.split('#')[0]}"
    return {"appId": config.WX_APPID, "timestamp": timestamp, "nonceStr": nonce,
            "signature": hashlib.sha1(raw.encode()).hexdigest()}
