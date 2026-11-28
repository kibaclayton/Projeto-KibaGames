""""Entrar pela Steam" (OpenID 2.0): a pessoa entra na página da própria Steam e o Nexus recebe só o SteamID64.

A senha nunca passa pelo Nexus. O vínculo só é gravado se as quatro condições valerem:

1. o retorno traz um `estado` de uso único, criado para um perfil logado, com prazo de dez minutos;
2. o navegador que volta é o mesmo que começou (cookie), para ninguém ligar a conta Steam de outra pessoa ao próprio
   perfil mandando o link de entrada para ela;
3. os campos assinados são coerentes: veio da Steam, para este endereço de volta, com um SteamID64 válido;
4. a própria Steam confirma a assinatura (`check_authentication`).

Documentação: https://steamcommunity.com/dev e https://openid.net/specs/openid-authentication-2_0.html
"""
import hashlib
import hmac
import http.client
import re
import secrets
import threading
import time
from urllib.parse import urlencode

from .images import fetch as http_fetch
from .trophies import SourceError

OPENID_URL = 'https://steamcommunity.com/openid/login'
OPENID_HOSTS = {'steamcommunity.com'}
NAMESPACE = 'http://specs.openid.net/auth/2.0'
ANY_IDENTITY = NAMESPACE + '/identifier_select'
CLAIMED_ID = re.compile(r'https://steamcommunity\.com/openid/id/(7656119[0-9]{10})')
MUST_BE_SIGNED = {'op_endpoint', 'claimed_id', 'identity', 'return_to', 'response_nonce', 'assoc_handle'}
COOKIE = 'nexus_steam'
LIFETIME = 600


def _digest(value: str) -> bytes:
    return hashlib.sha256(value.encode()).digest()


class PendingLogins:
    """Entradas começadas e ainda não concluídas, só na memória: uma por perfil, de uso único e com prazo."""

    def __init__(self, clock=time.monotonic):
        self._clock, self._lock, self._items = clock, threading.Lock(), {}

    def start(self, user_id: int) -> tuple[str, str]:
        state, cookie = secrets.token_urlsafe(24), secrets.token_urlsafe(24)
        with self._lock:
            now = self._clock()
            self._items = {key: item for key, item in self._items.items() if item['expires'] > now and item['user_id'] != user_id}
            self._items[state] = {'user_id': user_id, 'cookie': _digest(cookie), 'expires': now + LIFETIME}
        return state, cookie

    def take(self, state: str, cookie: str) -> int | None:
        """Perfil que começou a entrada. Com o cookie errado nada é consumido: quem começou ainda pode concluir."""
        with self._lock:
            item = self._items.get(state)
            if not item or item['expires'] <= self._clock() or not hmac.compare_digest(item['cookie'], _digest(cookie)):
                return None
            del self._items[state]
            return item['user_id']


def return_address(base: str, state: str) -> str:
    return f'{base}/api/steam/retorno?{urlencode({"estado": state})}'


def login_url(return_to: str, realm: str) -> str:
    return OPENID_URL + '?' + urlencode({'openid.ns': NAMESPACE, 'openid.mode': 'checkid_setup', 'openid.return_to': return_to,
                                         'openid.realm': realm, 'openid.identity': ANY_IDENTITY, 'openid.claimed_id': ANY_IDENTITY})


def verify(params: list[tuple[str, str]], return_to: str, fetch=None) -> str:
    """SteamID64 confirmado pela Steam. `params` são os pares da consulta recebida no retorno."""
    refused = SourceError('credenciais', 'A Steam não confirmou esta entrada.')
    fields = [(key, value) for key, value in params if key.startswith('openid.')]
    answer = dict(fields)
    if len(answer) != len(fields):
        raise refused
    match = CLAIMED_ID.fullmatch(answer.get('openid.claimed_id', ''))
    if (answer.get('openid.ns') != NAMESPACE or answer.get('openid.mode') != 'id_res' or answer.get('openid.op_endpoint') != OPENID_URL
            or answer.get('openid.return_to') != return_to or not match or answer.get('openid.identity') != answer.get('openid.claimed_id')
            or not MUST_BE_SIGNED <= set(answer.get('openid.signed', '').split(','))):
        raise refused
    body = urlencode({**answer, 'openid.mode': 'check_authentication'}).encode()
    try:
        _, data = (fetch or http_fetch)(OPENID_URL, 'text/plain', ('text/plain',), 4096, OPENID_HOSTS, 12,
                                        method='POST', body=body, headers={'Content-Type': 'application/x-www-form-urlencoded'})
    except (ValueError, OSError, http.client.HTTPException) as exc:
        raise SourceError('indisponivel', 'Não foi possível confirmar a entrada com a Steam agora.') from exc
    if 'is_valid:true' not in data.decode('utf-8', 'replace').split('\n'):
        raise refused
    return match.group(1)
