"""Chave única da Steam (do administrador) e "Entrar pela Steam": cada perfil liga a própria conta, sem digitar chave."""
import json
from urllib.parse import parse_qs, urlencode, urlsplit

import pytest
from fastapi.testclient import TestClient

from nexus_backend import steam_login, trophies
from nexus_backend.api import create_app
from tests.test_api import profile

SHARED = 'ABCDEF0123456789ABCDEF0123456789'
OWN = '11112222333344445555666677778888'
ADMIN_ID, FRIEND_ID = '76561198000000001', '76561198000000099'
RECENT = {'response': {'total_count': 1, 'games': [{'appid': 620, 'name': 'Portal 2', 'playtime_forever': 90}]}}
PLAYERS = {'response': {'players': []}}
BASE = 'http://127.0.0.1:48765'


class Steam:
    """Transporte simulado da Steam, com a assinatura de images.fetch: responde a Web API e a conferência do login."""

    def __init__(self):
        self.calls, self.valid, self.refused = [], True, False

    def __call__(self, url, accept, content_types, max_bytes, allowed_hosts=None, seconds=25, method='GET', body=None, headers=None):
        self.calls.append({'url': url, 'method': method, 'body': body, 'hosts': allowed_hosts})
        if url == steam_login.OPENID_URL:
            return 'text/plain', f'ns:http://specs.openid.net/auth/2.0\nis_valid:{"true" if self.valid else "false"}\n'.encode()
        if self.refused:
            raise ValueError('O servidor respondeu HTTP 403.')
        value = PLAYERS if 'GetPlayerSummaries' in url else RECENT
        return 'application/json', json.dumps(value).encode()


def steam_answer(return_to, steamid=FRIEND_ID, **changes):
    """O que a Steam anexa ao endereço de volta depois que a pessoa entra na conta dela."""
    claimed = f'https://steamcommunity.com/openid/id/{steamid}'
    values = {'openid.ns': 'http://specs.openid.net/auth/2.0', 'openid.mode': 'id_res', 'openid.op_endpoint': steam_login.OPENID_URL,
              'openid.claimed_id': claimed, 'openid.identity': claimed, 'openid.return_to': return_to,
              'openid.response_nonce': '2026-11-27T10:00:00Zabc', 'openid.assoc_handle': '1234567890',
              'openid.signed': 'signed,op_endpoint,claimed_id,identity,return_to,response_nonce,assoc_handle', 'openid.sig': 'assinatura=='}
    values.update({f'openid.{key}': value for key, value in changes.items()})
    return values


@pytest.fixture
def house(tmp_path, monkeypatch):
    steam = Steam()
    monkeypatch.setattr(trophies, 'http_fetch', steam)
    monkeypatch.setattr(steam_login, 'http_fetch', steam)
    app = create_app(tmp_path)
    with TestClient(app, base_url=BASE, client=('127.0.0.1', 5000)) as computer:
        _, admin = profile(computer)
        _, friend = profile(computer, 'Juan')
        yield {'app': app, 'steam': steam, 'pc': computer, 'admin': admin, 'friend': friend, 'dir': tmp_path}


def share_key(house):
    saved = house['pc'].put('/api/admin/steam-chave', headers=house['admin'], json={'api_key': SHARED})
    assert saved.status_code == 200, saved.text
    return saved


def begin(client, headers):
    started = client.post('/api/trofeus/steam/entrar', headers=headers)
    assert started.status_code == 200, started.text
    url = started.json()['url']
    return url, parse_qs(urlsplit(url).query)['openid.return_to'][0]


def come_back(client, return_to, answer):
    parts = urlsplit(return_to)
    return client.get(f'{parts.path}?{parts.query}&{urlencode(answer)}', follow_redirects=False)


def sources(house, who='friend'):
    return house['pc'].get('/api/trofeus/fontes', headers=house[who]).json()


def test_only_the_admin_on_this_computer_stores_the_shared_key_and_it_is_never_returned(house):
    pc = house['pc']
    assert pc.put('/api/admin/steam-chave', headers=house['friend'], json={'api_key': SHARED}).status_code == 403
    with TestClient(house['app'], base_url=BASE, client=('192.168.15.50', 5000)) as phone:
        assert phone.put('/api/admin/steam-chave', headers=house['admin'], json={'api_key': SHARED}).status_code == 403
    assert pc.put('/api/admin/steam-chave', headers=house['admin'], json={'api_key': 'curta-demais'}).status_code == 422
    assert pc.get('/api/admin/steam-chave', headers=house['admin']).json() == {'configurada': False}
    assert share_key(house).json()['configurada'] is True
    for reply in (pc.get('/api/admin/steam-chave', headers=house['admin']), pc.get('/api/trofeus/fontes', headers=house['friend'])):
        assert SHARED not in reply.text
    assert sources(house)['chave_compartilhada'] is True
    assert sources(house)['fontes']['steam']['configurada'] is False, 'the key alone links nobody'


def test_a_key_refused_by_steam_is_not_saved(house):
    house['steam'].refused = True
    reply = house['pc'].put('/api/admin/steam-chave', headers=house['admin'], json={'api_key': SHARED})
    assert reply.status_code == 422 and SHARED not in reply.text
    assert not (house['dir'] / 'steam-chave.json').exists()


def test_signing_in_through_steam_links_the_account_without_any_key_in_the_profile(house):
    share_key(house)
    url, return_to = begin(house['pc'], house['friend'])
    assert url.startswith(steam_login.OPENID_URL + '?') and SHARED not in url
    assert return_to.startswith(BASE + '/api/steam/retorno?estado=')
    done = come_back(house['pc'], return_to, steam_answer(return_to))
    assert done.status_code == 303 and done.headers['location'] == '/?steam=ligada'
    check = house['steam'].calls[-1]
    assert check['method'] == 'POST' and b'openid.mode=check_authentication' in check['body'] and check['hosts'] == {'steamcommunity.com'}
    linked = sources(house)['fontes']['steam']
    assert linked['configurada'] and linked['identificacao'] == FRIEND_ID and linked['chave_propria'] is False
    assert SHARED not in (house['dir'] / 'steam-perfil-2.json').read_text(encoding='utf-8')
    assert sources(house, 'admin')['fontes']['steam']['configurada'] is False, 'each profile links only itself'
    listed = house['pc'].get('/api/trofeus/steam/jogos', headers=house['friend'])
    assert listed.status_code == 200 and [item['id'] for item in listed.json()['itens']] == ['620']
    used = house['steam'].calls[-1]['url']
    assert f'key={SHARED}' in used and f'steamid={FRIEND_ID}' in used


@pytest.mark.parametrize('forged', [
    {'claimed_id': 'https://evil.example/openid/id/76561198000000099', 'identity': 'https://evil.example/openid/id/76561198000000099'},
    {'identity': 'https://steamcommunity.com/openid/id/76561198000000002'},
    {'op_endpoint': 'https://evil.example/openid/login'},
    {'return_to': BASE + '/api/steam/retorno?estado=outro'},
    {'signed': 'signed,op_endpoint,identity,return_to,response_nonce,assoc_handle'},
])
def test_forged_answers_link_nothing(house, forged):
    share_key(house)
    _, return_to = begin(house['pc'], house['friend'])
    done = come_back(house['pc'], return_to, steam_answer(return_to) | {f'openid.{key}': value for key, value in forged.items()})
    assert done.status_code == 303 and done.headers['location'] == '/?steam=falhou'
    assert sources(house)['fontes']['steam']['configurada'] is False


def test_steam_must_confirm_the_answer_and_cancel_is_reported(house):
    share_key(house)
    house['steam'].valid = False
    _, return_to = begin(house['pc'], house['friend'])
    assert come_back(house['pc'], return_to, steam_answer(return_to)).headers['location'] == '/?steam=falhou'
    _, return_to = begin(house['pc'], house['friend'])
    assert come_back(house['pc'], return_to, {'openid.mode': 'cancel'}).headers['location'] == '/?steam=cancelado'
    assert sources(house)['fontes']['steam']['configurada'] is False


def test_the_return_only_works_once_and_only_in_the_browser_that_started_it(house):
    share_key(house)
    _, return_to = begin(house['pc'], house['friend'])
    # Quem recebe o link de outra pessoa não tem o cookie deste navegador: nada é ligado.
    with TestClient(house['app'], base_url=BASE, client=('127.0.0.1', 5001)) as other_browser:
        assert come_back(other_browser, return_to, steam_answer(return_to)).headers['location'] == '/?steam=expirado'
    assert sources(house)['fontes']['steam']['configurada'] is False
    assert come_back(house['pc'], return_to, steam_answer(return_to)).headers['location'] == '/?steam=ligada'
    assert come_back(house['pc'], return_to, steam_answer(return_to, steamid=ADMIN_ID)).headers['location'] == '/?steam=expirado'
    assert sources(house)['fontes']['steam']['identificacao'] == FRIEND_ID


def test_a_blocked_profile_cannot_finish_the_link(house):
    share_key(house)
    _, return_to = begin(house['pc'], house['friend'])
    with house['app'].state.db.connection() as conn:
        conn.execute("UPDATE usuarios SET situacao='bloqueado' WHERE id=2")
    assert come_back(house['pc'], return_to, steam_answer(return_to)).headers['location'] == '/?steam=falhou'
    assert not (house['dir'] / 'steam-perfil-2.json').exists()


def test_entering_through_steam_needs_the_shared_key(house):
    assert house['pc'].post('/api/trofeus/steam/entrar', headers=house['friend']).status_code == 409


def test_over_https_the_cookie_is_secure_and_a_keyless_link_may_be_removed_from_the_phone(house):
    share_key(house)
    with TestClient(house['app'], base_url='https://127.0.0.1:8443', client=('100.64.0.7', 5000)) as phone:
        started = phone.post('/api/trofeus/steam/entrar', headers=house['friend'])
        assert started.status_code == 200, started.text
        return_to = parse_qs(urlsplit(started.json()['url']).query)['openid.return_to'][0]
        assert return_to.startswith('https://127.0.0.1:8443/api/steam/retorno?estado=')
        cookie = started.headers['set-cookie'].lower()
        assert 'httponly' in cookie and 'samesite=lax' in cookie and 'secure' in cookie and 'path=/api/steam' in cookie
        assert come_back(phone, return_to, steam_answer(return_to)).headers['location'] == '/?steam=ligada'
        assert phone.delete('/api/trofeus/fontes/steam', headers=house['friend']).status_code == 204


def test_own_keys_keep_working_and_the_admin_switches_to_the_shared_key(house):
    pc = house['pc']
    for who, steamid in (('admin', ADMIN_ID), ('friend', FRIEND_ID)):
        assert pc.put('/api/trofeus/fontes/steam', headers=house[who], json={'api_key': OWN, 'identificacao': steamid}).status_code == 200
    share_key(house)
    admin_link = sources(house, 'admin')['fontes']['steam']
    assert admin_link['configurada'] and admin_link['identificacao'] == ADMIN_ID and admin_link['chave_propria'] is False
    assert OWN not in (house['dir'] / 'steam-perfil-1.json').read_text(encoding='utf-8'), 'the admin keeps one key only'
    assert sources(house)['fontes']['steam']['chave_propria'] is True, 'other people keep the key they typed'
    with TestClient(house['app'], base_url=BASE, client=('192.168.15.50', 5000)) as phone:
        assert phone.delete('/api/trofeus/fontes/steam', headers=house['friend']).status_code == 403, 'a stored key is only removed on this computer'
    assert pc.delete('/api/admin/steam-chave', headers=house['admin']).status_code == 204
    waiting = sources(house, 'admin')['fontes']['steam']
    assert waiting['configurada'] is False and waiting['aguardando_chave'] is True and waiting['identificacao'] == ADMIN_ID
    share_key(house)
    assert sources(house, 'admin')['fontes']['steam']['configurada'] is True


def test_a_hand_edited_file_without_steam_confirmation_does_not_use_the_shared_key(house):
    share_key(house)
    (house['dir'] / 'steam-perfil-2.json').write_text(json.dumps({'identificacao': FRIEND_ID}), encoding='utf-8')
    assert sources(house)['fontes']['steam']['configurada'] is False
