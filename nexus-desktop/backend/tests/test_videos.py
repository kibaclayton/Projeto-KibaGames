"""Vídeos da aba Guia: chave do YouTube do administrador, busca, dados de um vídeo pedidos na hora e o que o guia guarda."""
import json
from urllib.parse import parse_qs, urlsplit

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from nexus_backend import covers, videos
from nexus_backend.api import create_app
from nexus_backend.guides import Guia
from tests.test_api import profile

KEY = 'AIzaSyTESTE_chave-inventada_1234567890'
VIDEO, PLAYLIST = 'dQw4w9WgXcQ', 'PLabcdefghij0123456789'
FOUND = {'items': [
    {'id': {'kind': 'youtube#video', 'videoId': VIDEO}, 'snippet': {'title': 'Platina &amp; colecionáveis', 'channelTitle': 'Canal A', 'thumbnails': {'medium': {'url': f'https://i.ytimg.com/vi/{VIDEO}/mqdefault.jpg'}}}},
    {'id': {'kind': 'youtube#playlist', 'playlistId': PLAYLIST}, 'snippet': {'title': 'Série completa', 'channelTitle': 'Canal B', 'thumbnails': {'medium': {'url': 'https://evil.example/x.jpg'}}}},
    {'id': {'kind': 'youtube#channel', 'channelId': 'UC123'}, 'snippet': {'title': 'um canal'}},
    {'id': {'kind': 'youtube#video', 'videoId': '"><script>'}, 'snippet': {'title': 'ruim'}},
]}
EMBED = {'title': 'Título oficial', 'author_name': 'Canal A', 'thumbnail_url': f'https://i.ytimg.com/vi/{VIDEO}/hqdefault.jpg', 'html': '<iframe></iframe>'}


class Google:
    """Transporte simulado do Google/YouTube, com a assinatura de images.fetch."""

    def __init__(self):
        self.calls, self.fail = [], 0

    def __call__(self, url, accept, content_types, max_bytes, allowed_hosts=None, seconds=25, method='GET', body=None, headers=None):
        self.calls.append((url, allowed_hosts))
        if self.fail:
            raise ValueError(f'O servidor respondeu HTTP {self.fail}.')
        if '/oembed' in url:
            return 'application/json', json.dumps(EMBED).encode()
        if '/search' in url:
            return 'application/json', json.dumps(FOUND).encode()
        return 'application/json', json.dumps({'items': []}).encode()


@pytest.fixture
def house(tmp_path, monkeypatch):
    google = Google()
    monkeypatch.setattr(videos, 'http_fetch', google)
    app = create_app(tmp_path)
    with TestClient(app, client=('127.0.0.1', 5000)) as pc:
        _, admin = profile(pc)
        _, friend = profile(pc, 'Juan')
        game = pc.post('/api/jogos', headers=friend, json={'nome': 'Alan Wake II'}).json()['id']
        yield {'app': app, 'pc': pc, 'google': google, 'admin': admin, 'friend': friend, 'game': game, 'dir': tmp_path}


def keep_key(house):
    saved = house['pc'].put('/api/admin/youtube-chave', headers=house['admin'], json={'api_key': KEY})
    assert saved.status_code == 200, saved.text


def search(house, text='Alan Wake II guia troféus platina', who='friend', game=None):
    return house['pc'].post('/api/videos/buscar', headers=house[who], json={'jogo_id': game or house['game'], 'texto': text})


def test_only_the_admin_on_this_computer_keeps_the_key_and_it_never_comes_back(house):
    pc = house['pc']
    assert pc.put('/api/admin/youtube-chave', headers=house['friend'], json={'api_key': KEY}).status_code == 403
    with TestClient(house['app'], client=('192.168.15.50', 5000)) as phone:
        assert phone.put('/api/admin/youtube-chave', headers=house['admin'], json={'api_key': KEY}).status_code == 403
    assert pc.put('/api/admin/youtube-chave', headers=house['admin'], json={'api_key': 'com espaco e curta'}).status_code == 422
    assert pc.get('/api/videos/chave', headers=house['friend']).json() == {'configurada': False}
    keep_key(house)
    for reply in (pc.get('/api/videos/chave', headers=house['friend']), pc.get('/api/admin/youtube-chave', headers=house['admin'])):
        assert reply.json()['configurada'] is True and KEY not in reply.text
    assert pc.delete('/api/admin/youtube-chave', headers=house['admin']).status_code == 204
    assert not (house['dir'] / 'youtube-chave.json').exists()


def test_a_key_google_refuses_is_not_saved(house):
    house['google'].fail = 400
    reply = house['pc'].put('/api/admin/youtube-chave', headers=house['admin'], json={'api_key': KEY})
    assert reply.status_code == 422 and KEY not in reply.text and not (house['dir'] / 'youtube-chave.json').exists()


def test_search_returns_only_videos_and_playlists_in_a_closed_format(house):
    assert search(house).status_code == 409, 'no key yet'
    keep_key(house)
    result = search(house)
    assert result.status_code == 200, result.text
    assert KEY not in result.text
    assert result.json()['itens'] == [
        {'tipo': 'video', 'id': VIDEO, 'titulo': 'Platina & colecionáveis', 'canal': 'Canal A', 'capa': f'https://i.ytimg.com/vi/{VIDEO}/mqdefault.jpg'},
        {'tipo': 'playlist', 'id': PLAYLIST, 'titulo': 'Série completa', 'canal': 'Canal B', 'capa': None}]
    url, hosts = house['google'].calls[-1]
    query = parse_qs(urlsplit(url).query)
    assert hosts == {'www.googleapis.com'} and query['safeSearch'] == ['strict'] and query['type'] == ['video,playlist'] and query['maxResults'] == ['10'] and query['regionCode'] == ['BR']


def test_the_same_search_is_not_asked_twice_and_nothing_is_written_to_disk(house):
    keep_key(house)
    before = {path.name for path in house['dir'].iterdir()}
    search(house, 'Platina  Alan Wake')
    asked = len(house['google'].calls)
    search(house, 'platina alan wake')
    assert len(house['google'].calls) == asked
    assert {path.name for path in house['dir'].iterdir()} == before


def test_search_needs_a_game_of_the_same_profile_and_has_a_limit_per_profile(house):
    keep_key(house)
    assert search(house, who='admin').status_code == 404, 'the game belongs to the other profile'
    assert search(house, text='   ').status_code == 422
    assert search(house, text='x' * 101).status_code == 422
    codes = [search(house, f'busca {i}').status_code for i in range(11)]
    assert codes[:10] == [200] * 10 and codes[10] == 429


@pytest.mark.parametrize('status', [400, 403, 429])
def test_a_refusal_from_google_mentions_the_daily_limit_and_the_key(house, status):
    keep_key(house)
    house['google'].fail = status
    reply = search(house)
    assert reply.status_code == 409 and 'limite' in reply.json()['detail'] and 'chave' in reply.json()['detail'] and KEY not in reply.text


def test_details_of_a_saved_video_come_from_the_public_embed_address_without_the_key(house):
    reply = house['pc'].get('/api/videos/info', headers=house['friend'], params={'tipo': 'video', 'id': VIDEO})
    assert reply.json() == {'titulo': 'Título oficial', 'canal': 'Canal A', 'capa': EMBED['thumbnail_url']}
    url, hosts = house['google'].calls[-1]
    assert url.startswith('https://www.youtube.com/oembed?') and 'key=' not in url and hosts == {'www.youtube.com'}
    house['pc'].get('/api/videos/info', headers=house['friend'], params={'tipo': 'playlist', 'id': PLAYLIST})
    assert 'playlist%3Flist%3D' + PLAYLIST in house['google'].calls[-1][0]
    for bad in ({'tipo': 'video', 'id': 'curto'}, {'tipo': 'canal', 'id': VIDEO}, {'tipo': 'playlist', 'id': 'a b'}):
        assert house['pc'].get('/api/videos/info', headers=house['friend'], params=bad).status_code == 422
    assert house['pc'].get('/api/videos/info', params={'tipo': 'video', 'id': VIDEO}).status_code == 401


def test_the_cover_of_a_video_may_pass_through_the_preview_proxy():
    assert 'i.ytimg.com' in covers.PREVIEW_HOSTS


def video(index=0, **changes):
    return {'tipo': 'video', 'id': f'abcdefghi{index:02d}', 'nota': '', **changes}


def test_the_guide_keeps_only_the_kind_the_id_and_a_note():
    saved = Guia.model_validate({'videos': [video(nota='o melhor'), {'tipo': 'playlist', 'id': PLAYLIST}]}).model_dump()['videos']
    assert saved == [{'tipo': 'video', 'id': 'abcdefghi00', 'nota': 'o melhor'}, {'tipo': 'playlist', 'id': PLAYLIST, 'nota': ''}]
    assert Guia.model_validate({'introducao': 'guia antigo'}).videos == []


@pytest.mark.parametrize('rows', [
    [video(i) for i in range(21)], [video(), video()], [video(id='curto')], [video(id='abcdefghi0"')], [video(nota='x' * 121)],
    [video(titulo='não pode guardar')], [{'tipo': 'playlist', 'id': 'curta'}], [{'tipo': 'canal', 'id': PLAYLIST}],
])
def test_invalid_videos_are_refused(rows):
    with pytest.raises(ValidationError):
        Guia.model_validate({'videos': rows})
