"""
Benutzerkonten und Anmeldung für den lokalen Helfer.

- Passwörter nur als PBKDF2-SHA256-Hash (310 000 Iterationen, Salt je Konto).
- Alle melden sich mit derselben E-Mail-Adresse an (SHARED_EMAIL); Name und Passwort sind persönlich.
- Anmeldung nur, wenn Name, E-Mail-Adresse und Passwort übereinstimmen.
- Sperre nach wiederholten Fehlversuchen, Sitzungen mit Ablaufzeit.
- Ein Computer, ein Benutzer: Beim ersten Öffnen meldet man sich mit dem gemeinsamen Einrichtungs-
  zugang (Admin, medien@grundrechtsinitiative.ch) an und legt sofort das eigene persönliche Konto an.
  Danach ist die Anmeldung als Admin auf diesem Computer nicht mehr möglich.
- Das Einrichtungspasswort steht nicht im Quellcode, nur sein PBKDF2-Hash (SETUP_HASH).
- Alle Benutzer haben dieselben Rechte (keine Rollen).
- Passwort vergessen: helper/users.json löschen und neu einrichten (Anwendungsdaten bleiben erhalten).
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import secrets
import threading
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
USERS_PATH = Path(os.environ.get("HWA_USERS") or HERE / "users.json")
ITERATIONS = 310_000
SESSION_TTL = 12 * 3600
MAX_FAILS = 5
LOCK_SECONDS = 300
SETUP_TTL = 30 * 60
# Hash des gemeinsamen Einrichtungspassworts (PBKDF2-SHA256). Für Tests über HWA_SETUP_HASH ersetzbar.
SETUP_HASH = os.environ.get("HWA_SETUP_HASH") or "pbkdf2_sha256$310000$Y9Bml/NGjrvm3iuLBgc8KA==$AY3ZWQcEGMxijmLwvFCu4Knpq6PVrY98u+vnoWmTbis="
MASTER_NAME = "Admin"
# Gemeinsame Login-Adresse für alle Benutzer und den Einrichtungszugang.
SHARED_EMAIL = "medien@grundrechtsinitiative.ch"
MASTER_EMAIL = SHARED_EMAIL
AREAS = ("kommunikation", "initiative", "medienanfragen", "tournee", "innovation", "bildgenerator", "daten")

_lock = threading.RLock()
_sessions: dict[str, dict] = {}
_fails: dict[str, list[float]] = {}
_setup_tokens: dict[str, float] = {}


class AuthError(Exception):
    def __init__(self, message: str, status: int = 400):
        super().__init__(message)
        self.status = status


def now() -> str:
    return datetime.now(timezone.utc).isoformat()


# ------------------------------------------------------------------ Hashing
def hash_password(pw: str) -> str:
    salt = secrets.token_bytes(16)
    dk = hashlib.pbkdf2_hmac("sha256", pw.encode("utf-8"), salt, ITERATIONS)
    return f"pbkdf2_sha256${ITERATIONS}${base64.b64encode(salt).decode()}${base64.b64encode(dk).decode()}"


def verify_password(pw: str, stored: str) -> bool:
    try:
        algo, it, salt_b64, hash_b64 = stored.split("$")
        if algo != "pbkdf2_sha256":
            return False
        dk = hashlib.pbkdf2_hmac("sha256", pw.encode("utf-8"), base64.b64decode(salt_b64), int(it))
        return hmac.compare_digest(dk, base64.b64decode(hash_b64))
    except Exception:
        return False


_DUMMY = hash_password(secrets.token_hex(8))  # gleiche Rechenzeit auch bei unbekanntem Konto


def check_policy(pw: str, name: str = "", email: str = "") -> None:
    if len(pw) < 12:
        raise AuthError("Das Passwort muss mindestens 12 Zeichen lang sein.")
    if not (any(c.isupper() for c in pw) and any(c.islower() for c in pw) and any(c.isdigit() for c in pw)):
        raise AuthError("Das Passwort braucht Gross- und Kleinbuchstaben sowie mindestens eine Ziffer.")
    low = pw.lower()
    for bad in ("grundrechtsinitiative", "passwort", "password", "123456"):
        if bad in low:
            raise AuthError("Das Passwort ist zu leicht zu erraten.")
    if name and name.lower() in low or email and email.split("@")[0].lower() in low:
        raise AuthError("Das Passwort darf Name oder E-Mail-Adresse nicht enthalten.")


# ------------------------------------------------------------------ Speicher
def _load() -> list[dict]:
    try:
        return json.loads(USERS_PATH.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return []


def _save(users: list[dict]) -> None:
    tmp = USERS_PATH.with_suffix(".tmp")
    tmp.write_text(json.dumps(users, indent=1, ensure_ascii=False), encoding="utf-8")
    tmp.replace(USERS_PATH)
    try:
        os.chmod(USERS_PATH, 0o600)
    except OSError:
        pass


def _personal(users: list[dict]) -> dict | None:
    """Das persönliche Konto dieses Computers (ältere Einträge ohne «personal» zählen nicht)."""
    return next((u for u in users if u.get("personal")), None)


def public(u: dict) -> dict:
    out = {k: u.get(k) for k in ("id", "name", "email", "createdAt", "updatedAt", "lastLogin")}
    # Alle Benutzer haben dieselben Rechte.
    out.update({"role": "admin", "areas": list(AREAS), "locked": False, "mustChange": False, "master": False})
    return out


def needs_setup() -> bool:
    with _lock:
        return _personal(_load()) is None


def account() -> dict | None:
    with _lock:
        u = _personal(_load())
        return public(u) if u else None


# ------------------------------------------------------------------ Anmeldung
def _norm(s: str) -> str:
    return " ".join((s or "").split()).casefold()


def _is_setup_identity(name: str, email: str) -> bool:
    return _norm(name) == _norm(MASTER_NAME) and (email or "").strip().lower() == MASTER_EMAIL


def _email_ok(u: dict, email: str) -> bool:
    """Gemeinsame Adresse; die früher hinterlegte persönliche Adresse gilt nur noch bis zur nächsten Anmeldung."""
    e = (email or "").strip().lower()
    return e == SHARED_EMAIL or e == (u.get("email") or "").lower()


def _new_session(uid: str) -> str:
    token = secrets.token_urlsafe(32)
    _sessions[token] = {"userId": uid, "exp": time.time() + SESSION_TTL}
    return token


def login(name: str, email: str, password: str, client: str = "") -> dict:
    """Gibt {token, user} zurück – oder {setup: True, token} beim ersten Öffnen mit dem Einrichtungszugang."""
    key = f"{(email or '').strip().lower()}|{client}"
    with _lock:
        recent = [t for t in _fails.get(key, []) if time.time() - t < LOCK_SECONDS]
        _fails[key] = recent
        if len(recent) >= MAX_FAILS:
            raise AuthError("Zu viele Fehlversuche. Bitte in 5 Minuten erneut versuchen.", 429)
        users = _load()
        u = _personal(users)
        if u is None:
            ok = verify_password(password or "", SETUP_HASH)
            if not ok or not _is_setup_identity(name, email):
                _fails[key].append(time.time())
                raise AuthError(f"Anmeldung fehlgeschlagen. Beim ersten Öffnen bitte mit dem Einrichtungszugang (Name «Admin», E-Mail {SHARED_EMAIL} und Einrichtungspasswort) anmelden.", 401)
            _fails.pop(key, None)
            token = secrets.token_urlsafe(32)
            _setup_tokens[token] = time.time() + SETUP_TTL
            return {"setup": True, "token": token}
        if _is_setup_identity(name, email) and _norm(u["name"]) != _norm(name):
            raise AuthError(f"Auf diesem Computer ist bereits ein persönliches Konto eingerichtet. Die Anmeldung als Admin ist nicht mehr möglich – bitte mit Name, E-Mail-Adresse und Passwort von «{u['name']}» anmelden.", 403)
        ok = verify_password(password or "", u["hash"])
        if not ok or _norm(u["name"]) != _norm(name) or not _email_ok(u, email):
            _fails[key].append(time.time())
            raise AuthError(f"Anmeldung fehlgeschlagen: Name, E-Mail-Adresse ({SHARED_EMAIL}) und Passwort stimmen nicht überein.", 401)
        _fails.pop(key, None)
        u["email"] = SHARED_EMAIL  # bestehende Konten auf die gemeinsame Adresse umstellen
        u["lastLogin"] = now()
        _save(users)
        return {"token": _new_session(u["id"]), "user": public(u)}


def _validate_identity(name: str, email: str = "") -> tuple[str, str]:
    """Der Name ist persönlich, die E-Mail-Adresse ist für alle gleich (Eingabe wird ignoriert)."""
    n = " ".join((name or "").split())
    if not n:
        raise AuthError("Bitte Ihren Namen eingeben.")
    if _norm(n) == _norm(MASTER_NAME):
        raise AuthError("Bitte Ihren eigenen Namen verwenden, nicht «Admin».")
    return n, SHARED_EMAIL


def complete_setup(token: str, name: str, email: str, password: str) -> dict:
    """Legt das persönliche Konto dieses Computers an. Danach ist der Einrichtungszugang gesperrt."""
    with _lock:
        exp = _setup_tokens.get(token or "")
        if not exp or exp < time.time():
            _setup_tokens.pop(token or "", None)
            raise AuthError("Die Einrichtung ist abgelaufen. Bitte erneut mit dem Einrichtungszugang anmelden.", 401)
        if _personal(_load()) is not None:
            raise AuthError("Auf diesem Computer ist bereits ein persönliches Konto eingerichtet.", 409)
        n, e = _validate_identity(name, email)
        check_policy(password, n, e)
        if verify_password(password, SETUP_HASH):
            raise AuthError("Bitte ein eigenes Passwort wählen, nicht das Einrichtungspasswort.")
        u = {
            "id": str(uuid.uuid4()), "name": n, "email": e, "personal": True,
            "hash": hash_password(password), "createdAt": now(), "updatedAt": now(), "lastLogin": now(),
        }
        _save([u])  # ein Computer, ein Benutzer – frühere Einträge entfallen
        _setup_tokens.pop(token, None)
        _sessions.clear()
        return {"token": _new_session(u["id"]), "user": public(u)}


def logout(token: str) -> None:
    with _lock:
        _sessions.pop(token, None)


def session_user(token: str | None) -> dict | None:
    if not token:
        return None
    with _lock:
        s = _sessions.get(token)
        if not s or s["exp"] < time.time():
            _sessions.pop(token or "", None)
            return None
        u = _personal(_load())
        if not u or u["id"] != s["userId"]:
            _sessions.pop(token, None)
            return None
        s["exp"] = time.time() + SESSION_TTL  # gleitende Gültigkeit
        return u


def verify(user: dict, password: str) -> bool:
    """Prüft das Login-Passwort des angemeldeten Kontos (z. B. zum Öffnen des Passwort-Tresors). Sperre nach Fehlversuchen."""
    key = f"verify|{user.get('id', '')}"
    with _lock:
        recent = [t for t in _fails.get(key, []) if time.time() - t < LOCK_SECONDS]
        _fails[key] = recent
        if len(recent) >= MAX_FAILS:
            raise AuthError("Zu viele Fehlversuche. Bitte in 5 Minuten erneut versuchen.", 429)
        u = _personal(_load())
        if not u or u["id"] != user.get("id") or not verify_password(password or "", u["hash"]):
            _fails[key].append(time.time())
            raise AuthError("Das Passwort ist falsch.", 401)
        _fails.pop(key, None)
        return True


def change_password(user: dict, old: str, new: str) -> dict:
    with _lock:
        users = _load()
        u = _personal(users)
        if not u or u["id"] != user["id"] or not verify_password(old, u["hash"]):
            raise AuthError("Das bisherige Passwort ist falsch.", 401)
        if old == new:
            raise AuthError("Das neue Passwort muss sich vom bisherigen unterscheiden.")
        check_policy(new, u["name"], u["email"])
        if verify_password(new, SETUP_HASH):
            raise AuthError("Bitte ein eigenes Passwort wählen, nicht das Einrichtungspasswort.")
        u["hash"] = hash_password(new)
        u["updatedAt"] = now()
        _save(users)
        return public(u)


def update_profile(user: dict, name: str, email: str) -> dict:
    with _lock:
        users = _load()
        u = _personal(users)
        if not u or u["id"] != user["id"]:
            raise AuthError("Konto nicht gefunden.", 404)
        u["name"], u["email"] = _validate_identity(name, email)
        u["updatedAt"] = now()
        _save(users)
        return public(u)
