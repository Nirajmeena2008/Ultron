#!/usr/bin/env python3
import json
import sys
import time
from evdev import UInput, AbsInfo, ecodes as e

CHAR_MAP = {
    "a": (e.KEY_A, False), "b": (e.KEY_B, False), "c": (e.KEY_C, False),
    "d": (e.KEY_D, False), "e": (e.KEY_E, False), "f": (e.KEY_F, False),
    "g": (e.KEY_G, False), "h": (e.KEY_H, False), "i": (e.KEY_I, False),
    "j": (e.KEY_J, False), "k": (e.KEY_K, False), "l": (e.KEY_L, False),
    "m": (e.KEY_M, False), "n": (e.KEY_N, False), "o": (e.KEY_O, False),
    "p": (e.KEY_P, False), "q": (e.KEY_Q, False), "r": (e.KEY_R, False),
    "s": (e.KEY_S, False), "t": (e.KEY_T, False), "u": (e.KEY_U, False),
    "v": (e.KEY_V, False), "w": (e.KEY_W, False), "x": (e.KEY_X, False),
    "y": (e.KEY_Y, False), "z": (e.KEY_Z, False),
    "0": (e.KEY_0, False), "1": (e.KEY_1, False), "2": (e.KEY_2, False),
    "3": (e.KEY_3, False), "4": (e.KEY_4, False), "5": (e.KEY_5, False),
    "6": (e.KEY_6, False), "7": (e.KEY_7, False), "8": (e.KEY_8, False),
    "9": (e.KEY_9, False),
    " ": (e.KEY_SPACE, False), "\n": (e.KEY_ENTER, False), "\t": (e.KEY_TAB, False),
    ".": (e.KEY_DOT, False), ",": (e.KEY_COMMA, False), "/": (e.KEY_SLASH, False),
    "-": (e.KEY_MINUS, False), "=": (e.KEY_EQUAL, False), ";": (e.KEY_SEMICOLON, False),
    "'": (e.KEY_APOSTROPHE, False), "[": (e.KEY_LEFTBRACE, False), "]": (e.KEY_RIGHTBRACE, False),
    "\\": (e.KEY_BACKSLASH, False), "`": (e.KEY_GRAVE, False),
    "!": (e.KEY_1, True), "@": (e.KEY_2, True), "#": (e.KEY_3, True),
    "$": (e.KEY_4, True), "%": (e.KEY_5, True), "^": (e.KEY_6, True),
    "&": (e.KEY_7, True), "*": (e.KEY_8, True), "(": (e.KEY_9, True),
    ")": (e.KEY_0, True), "_": (e.KEY_MINUS, True), "+": (e.KEY_EQUAL, True),
    ":": (e.KEY_SEMICOLON, True), '"': (e.KEY_APOSTROPHE, True),
    "<": (e.KEY_COMMA, True), ">": (e.KEY_DOT, True), "?": (e.KEY_SLASH, True),
    "{": (e.KEY_LEFTBRACE, True), "}": (e.KEY_RIGHTBRACE, True), "|": (e.KEY_BACKSLASH, True),
    "~": (e.KEY_GRAVE, True),
}

KEY_ALIASES = {
    "ctrl": e.KEY_LEFTCTRL, "control": e.KEY_LEFTCTRL,
    "shift": e.KEY_LEFTSHIFT, "alt": e.KEY_LEFTALT,
    "super": e.KEY_LEFTMETA, "meta": e.KEY_LEFTMETA, "win": e.KEY_LEFTMETA,
    "enter": e.KEY_ENTER, "return": e.KEY_ENTER,
    "esc": e.KEY_ESC, "escape": e.KEY_ESC,
    "tab": e.KEY_TAB, "space": e.KEY_SPACE,
    "backspace": e.KEY_BACKSPACE, "delete": e.KEY_DELETE, "del": e.KEY_DELETE,
    "up": e.KEY_UP, "down": e.KEY_DOWN, "left": e.KEY_LEFT, "right": e.KEY_RIGHT,
    "home": e.KEY_HOME, "end": e.KEY_END, "pageup": e.KEY_PAGEUP, "pagedown": e.KEY_PAGEDOWN,
}
for i in range(1, 13):
    KEY_ALIASES[f"f{i}"] = getattr(e, f"KEY_F{i}")


def resolve_key(name: str):
    k = name.strip().lower()
    if k in KEY_ALIASES:
        return KEY_ALIASES[k]
    if len(k) == 1 and k in CHAR_MAP:
        return CHAR_MAP[k][0]
    upper = f"KEY_{k.upper()}"
    return getattr(e, upper, None)


def execute_action(ui, payload: dict, w: int, h: int):
    action = payload.get("type")

    if action == "type_text":
        for ch in payload.get("text", ""):
            low = ch.lower()
            upper = ch.isupper()
            if ch in CHAR_MAP:
                code, need_shift = CHAR_MAP[ch]
            elif low in CHAR_MAP:
                code, need_shift = CHAR_MAP[low][0], upper
            else:
                continue
            if need_shift:
                ui.write(e.EV_KEY, e.KEY_LEFTSHIFT, 1)
            ui.write(e.EV_KEY, code, 1)
            ui.write(e.EV_KEY, code, 0)
            if need_shift:
                ui.write(e.EV_KEY, e.KEY_LEFTSHIFT, 0)
            ui.syn()
            time.sleep(0.012)

    elif action == "press_key":
        parts = [resolve_key(p) for p in payload.get("key", "").split("+")]
        parts = [p for p in parts if p is not None]
        for p in parts:
            ui.write(e.EV_KEY, p, 1)
        ui.syn()
        time.sleep(0.045)
        for p in reversed(parts):
            ui.write(e.EV_KEY, p, 0)
        ui.syn()

    elif action in ("move_mouse", "click", "double_click", "right_click"):
        x = max(0, min(w, int(payload.get("x", 0))))
        y = max(0, min(h, int(payload.get("y", 0))))
        ui.write(e.EV_ABS, e.ABS_X, x)
        ui.write(e.EV_ABS, e.ABS_Y, y)
        ui.syn()
        time.sleep(0.055)
        if action == "click":
            ui.write(e.EV_KEY, e.BTN_LEFT, 1)
            ui.syn()
            time.sleep(0.04)
            ui.write(e.EV_KEY, e.BTN_LEFT, 0)
            ui.syn()
        elif action == "double_click":
            for _ in range(2):
                ui.write(e.EV_KEY, e.BTN_LEFT, 1)
                ui.syn()
                time.sleep(0.035)
                ui.write(e.EV_KEY, e.BTN_LEFT, 0)
                ui.syn()
                time.sleep(0.055)
        elif action == "right_click":
            ui.write(e.EV_KEY, e.BTN_RIGHT, 1)
            ui.syn()
            time.sleep(0.04)
            ui.write(e.EV_KEY, e.BTN_RIGHT, 0)
            ui.syn()

    elif action == "scroll":
        amt = max(1, min(15, int(payload.get("amount", 4))))
        val = 1 if payload.get("direction") == "up" else -1
        for _ in range(amt):
            ui.write(e.EV_REL, e.REL_WHEEL, val)
            ui.syn()
            time.sleep(0.03)


def main():
    daemon_mode = "--daemon" in sys.argv
    w = 1920
    h = 1080
    first_payload = None

    if not daemon_mode:
        first_payload = json.loads(sys.stdin.read())
        w = int(first_payload.get("screenWidth") or 1920)
        h = int(first_payload.get("screenHeight") or 1080)

    all_keys = [k for k in range(1, 248)] + [e.BTN_LEFT, e.BTN_RIGHT, e.BTN_MIDDLE]
    cap = {
        e.EV_KEY: all_keys,
        e.EV_REL: [e.REL_WHEEL, e.REL_X, e.REL_Y],
        e.EV_ABS: [
            (e.ABS_X, AbsInfo(value=0, min=0, max=w, fuzz=0, flat=0, resolution=0)),
            (e.ABS_Y, AbsInfo(value=0, min=0, max=h, fuzz=0, flat=0, resolution=0)),
        ],
    }

    with UInput(cap, name="ultron-virtual-input") as ui:
        # Allow KDE Wayland / libinput enough time to register the virtual device once
        time.sleep(0.25)
        if not daemon_mode and first_payload is not None:
            execute_action(ui, first_payload, w, h)
            return

        for line in sys.stdin:
            line = line.strip()
            if not line:
                continue
            try:
                payload = json.loads(line)
                pw = int(payload.get("screenWidth") or w)
                ph = int(payload.get("screenHeight") or h)
                execute_action(ui, payload, pw, ph)
                sys.stdout.write("OK\n")
                sys.stdout.flush()
            except Exception as exc:
                sys.stdout.write(f"ERR:{exc}\n")
                sys.stdout.flush()


if __name__ == "__main__":
    main()
