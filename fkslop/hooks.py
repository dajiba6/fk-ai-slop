"""Run commands from DATA_DIR/hooks.yaml when an item changes.

The file lives in the data directory, next to state.json, so personal scripts and
paths stay out of this repository. Each entry looks like:

    - name: notes
      events: [favorite, summary]
      enabled: true
      run: /path/to/script.py
      env:
        CLIP_DIR: /path/to/vault/Clippings

`events` is one event name or a list. The key is not `on`: a bare `on` is a
boolean in YAML, so the entry would be stored and then never match. `enabled:
false` keeps the entry but does not
run it. `run` is an argv list, or a string split on whitespace with quotes
honored; it is not a shell. The command receives one JSON object on stdin and
should exit 0. A failure is logged and does not undo the action that fired it.
"""
import json
import logging
import os
import shlex
import subprocess
import threading
import time

import yaml

from fkslop import config, store

log = logging.getLogger("fkslop")

TIMEOUT = 120
_ENV_KEYS = ("PATH", "HOME", "LANG", "LC_ALL", "LC_CTYPE", "USER", "LOGNAME", "TMPDIR", "TZ")


def _path():
    return config.DATA_DIR / "hooks.yaml"


def load():
    """Entries from hooks.yaml. A missing file, or one that cannot be read, yields none."""
    path = _path()
    if not path.is_file():
        return []
    try:
        data = yaml.safe_load(path.read_text(encoding="utf-8"))
    except Exception:
        log.exception("hooks.yaml 读不了")
        return []
    if data is None:
        return []
    if not isinstance(data, list):
        log.warning("hooks.yaml 应该是一组条目")
        return []
    entries = []
    for entry in data:
        if isinstance(entry, dict):
            entries.append(entry)
        else:
            log.warning("hooks.yaml 里有一条不是映射，已跳过")
    return entries


def _events(entry):
    raw = entry.get("events")
    if isinstance(raw, str):
        return [raw]
    if isinstance(raw, list):
        return [item for item in raw if isinstance(item, str)]
    return []


def matching(event):
    """Enabled entries subscribed to this event that name a command."""
    found = []
    for entry in load():
        if entry.get("enabled") is False:
            continue
        if event not in _events(entry):
            continue
        run = entry.get("run")
        if not isinstance(run, (str, list)) or not run:
            log.warning("hook %s 没有 run，已跳过", entry.get("name") or event)
            continue
        found.append(entry)
    return found


def capture(iid, event, on=None):
    """JSON-ready facts about an item. None when the item is already gone."""
    meta, _ = store.read_item(iid)
    if not meta:
        return None
    directory = store.item_dir(iid)
    summary = directory / "summary.md"
    transcript = directory / "transcript.json"
    state = store.load_state()
    base = config.PUBLIC_URL.rstrip("/")
    return {
        "event": event,
        "on": on,
        "favorite": iid in set(state.get("favorite") or []),
        "id": iid,
        "title": meta.get("title"),
        "author": meta.get("author"),
        "subtitle": meta.get("subtitle"),
        "url": meta.get("url"),
        "site_url": f"{base}/p/{iid}" if base else None,
        "published": meta.get("published"),
        "kind": meta.get("kind"),
        "platform": meta.get("platform"),
        "topics": list(meta.get("topics") or []),
        "entities": list(meta.get("entities") or []),
        "summary_path": str(summary) if summary.is_file() else None,
        "transcript_path": str(transcript) if transcript.is_file() else None,
        "item_dir": str(directory),
    }


def _argv(run):
    if isinstance(run, list):
        return [str(part) for part in run]
    return shlex.split(str(run))


def _env(entry):
    """Pass a small environment plus the entry's own env, not the process secrets."""
    env = {key: os.environ[key] for key in _ENV_KEYS if key in os.environ}
    env["FK_DATA_DIR"] = str(config.DATA_DIR)
    if config.PUBLIC_URL:
        env["FK_PUBLIC_URL"] = config.PUBLIC_URL
    extra = entry.get("env") or {}
    if isinstance(extra, dict):
        for key, value in extra.items():
            if value is not None:
                env[str(key)] = str(value)
    return env


def deliver(entry, payload):
    name = entry.get("name") or entry.get("run")
    event, iid = payload.get("event"), payload.get("id")
    log.info("hook %s 触发 %s %s", name, event, iid)
    started = time.time()
    try:
        result = subprocess.run(
            _argv(entry["run"]),
            input=json.dumps(payload, ensure_ascii=False).encode(),
            capture_output=True,
            timeout=TIMEOUT,
            env=_env(entry),
            cwd=str(config.DATA_DIR),
            check=False,
        )
    except Exception as exc:
        log.warning("hook %s 没跑起来：%s", name, exc)
        return
    if result.returncode != 0:
        detail = (result.stderr or result.stdout or b"").decode("utf-8", "replace").strip()
        log.warning("hook %s 退出 %s：%s", name, result.returncode, detail[:300])
        return
    log.info("hook %s 完成 %s %s（%.1fs）", name, event, iid, time.time() - started)


def emit(event, iid, on=None, snapshot=None):
    """Run matching commands in the background. Returns their names. `snapshot` is for events fired after the files are gone."""
    try:
        entries = matching(event)
        if not entries:
            return []
        if snapshot is None:
            payload = capture(iid, event, on)
        else:
            payload = {**snapshot, "event": event, "on": on}
        if not payload:
            return []
    except Exception:
        log.exception("hook %s %s 准备失败", event, iid)
        return []
    for entry in entries:
        threading.Thread(target=deliver, args=(entry, payload), name=f"hook-{event}", daemon=True).start()
    return [str(entry.get("name") or entry.get("run")) for entry in entries]
