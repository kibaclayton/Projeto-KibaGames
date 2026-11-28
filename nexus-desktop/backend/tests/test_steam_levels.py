"""Classificação dos troféus da Steam: o que é gravado na sincronização e no visualizador, e o que uma falha não muda."""
import json
from urllib.parse import parse_qs, urlparse

from fastapi.testclient import TestClient

from nexus_backend import covers, trophies
from nexus_backend.api import create_app
from nexus_backend.database import Database
from tests.test_api import profile

ACCOUNT_A = {'api_key': 'ABCDEF0123456789ABCDEF0123456789', 'identificacao': '76561198000000001'}
ACCOUNT_B = {'api_key': ACCOUNT_A['api_key'], 'identificacao': '76561198000000002'}


class FakeSteam:
    """achieved[app] = {nome: 0|1}, ou um código HTTP, ou o corpo cru; rarity[app] = {nome: %} ou None (falha)."""
    def __init__(self):
        self.achieved = {'10': {'a': 1, 'b': 1, 'c': 1, 'd': 0}, '20': {'x': 0, 'y': 0}}
        self.rarity = {'10': {'a': 5.0, 'b': 20.0, 'c': 80.0, 'd': 1.0}, '20': {'x': 50.0, 'y': 2.0}}
        self.playtime = {'10': 600, '20': 30}
        self.calls = []

    def count(self, kind):
        return sum(1 for call in self.calls if call == kind)

    def fetch(self, url, accept, content_types, max_bytes, allowed_hosts=None, seconds=25, method='GET', body=None, headers=None):
        parsed = urlparse(url)
        kind = parsed.path.split('/')[2]
        query = parse_qs(parsed.query)
        self.calls.append(kind)
        if kind == 'GetPlayerAchievements':
            state = self.achieved[query['appid'][0]]
            if isinstance(state, int):
                raise ValueError(f'O servidor respondeu HTTP {state}.')
            if 'playerstats' in state:
                body = state
            else:
                body = {'playerstats': {'success': True, 'achievements': [{'apiname': name, 'achieved': flag} for name, flag in state.items()]}}
        elif kind == 'GetGlobalAchievementPercentagesForApp':
            rarity = self.rarity[query['gameid'][0]]
            if rarity is None:
                raise ValueError('O servidor respondeu HTTP 500.')
            body = {'achievementpercentages': {'achievements': [{'name': n, 'percent': p} for n, p in rarity.items()]}}
        elif kind == 'GetOwnedGames':
            if self.playtime is None:
                raise ValueError('O servidor respondeu HTTP 500.')
            body = {'response': {'game_count': len(self.playtime), 'games': [{'appid': int(a), 'name': 'j', 'playtime_forever': m} for a, m in self.playtime.items()]}}
        elif kind == 'GetSchemaForGame':
            body = {'game': {}}
        elif kind == 'GetRecentlyPlayedGames':
            body = {'response': {'total_count': 0}}
        else:
            raise AssertionError('URL inesperada: ' + url)
        return 'application/json', json.dumps(body).encode()


def library(tmp_path, apps=('10', '20')) -> Database:
    db = Database(tmp_path)
    db.initialize()
    with db.connection() as conn:
        conn.execute("INSERT INTO usuarios(nome,nome_chave,senha_hash) VALUES('Kiba','kiba','x')")
        for index, app_id in enumerate(apps, 1):
            conn.execute("INSERT INTO jogos(usuario_id,nome,nome_chave,plataforma,posicao,fonte_externa,id_externo) VALUES(1,?,?,'PC',?,'steam',?)",
                         (f'Jogo {app_id}', f'jogo {app_id}', index, app_id))
    return db


def sync(db, steam, cache=None, account=ACCOUNT_A, game_id=None):
    with db.connection() as conn:
        return trophies.sync(conn, 1, {'steam': account}, game_id, steam.fetch, cache)


def rows(db) -> dict:
    with db.connection() as conn:
        return {r['app_id']: dict(r) for r in conn.execute('SELECT * FROM trofeus_steam ORDER BY jogo_id')}


def kinds(row) -> tuple:
    return row['ouro'], row['prata'], row['bronze'], row['total']


def test_sync_classifies_by_rarity_and_reads_playtime_once_without_touching_the_library_hours(tmp_path):
    db, steam = library(tmp_path), FakeSteam()
    result = sync(db, steam)
    stored = rows(db)
    assert kinds(stored['10']) == (1, 1, 1, 4) and stored['10']['conta'] == ACCOUNT_A['identificacao'] and stored['10']['minutos'] == 600
    assert kinds(stored['20']) == (0, 0, 0, 2) and stored['20']['minutos'] == 30
    assert result['sem_classificacao'] == 0 and len(result['atualizados']) == 2
    assert steam.count('GetOwnedGames') == 1 and steam.count('GetGlobalAchievementPercentagesForApp') == 1, 'no rarity for a game with nothing earned'
    with db.connection() as conn:
        assert [r[0] for r in conn.execute('SELECT minutos_jogados FROM jogos')] == [0, 0]
    assert all('conquistadas' not in item for item in result['atualizados'])


def test_a_game_without_achievements_is_verified_with_zero_and_a_vague_answer_is_not(tmp_path):
    db, steam = library(tmp_path, ('10', '20', '30')), FakeSteam()
    steam.achieved.update({'10': 400, '20': {'playerstats': {'success': True}}, '30': {'playerstats': {'success': False}}})
    result = sync(db, steam)
    stored = rows(db)
    assert set(stored) == {'10', '20'} and kinds(stored['10']) == kinds(stored['20']) == (0, 0, 0, 0)
    assert [item['codigo'] for item in result['ignorados']] == ['sem_conquistas'] * 3


def test_a_rarity_failure_never_downgrades_and_is_not_cached(tmp_path):
    db, steam, cache = library(tmp_path, ('10',)), FakeSteam(), covers.Cache(3600)
    sync(db, steam)
    steam.achieved['10']['d'] = 1
    for broken in (None, {}):  # erro e resposta vazia
        steam.rarity['10'] = broken
        result = sync(db, steam, cache)
        assert result['sem_classificacao'] == 1 and kinds(rows(db)['10']) == (1, 1, 1, 4)
    with db.connection() as conn:
        assert conn.execute('SELECT trofeus_obtidos FROM jogos').fetchone()[0] == 4, 'the counts still update'
    steam.rarity['10'] = {'a': 5.0, 'b': 20.0, 'c': 80.0, 'd': 1.0}
    asked = steam.count('GetGlobalAchievementPercentagesForApp')
    assert sync(db, steam, cache)['sem_classificacao'] == 0
    assert steam.count('GetGlobalAchievementPercentagesForApp') == asked + 1 and kinds(rows(db)['10']) == (2, 1, 1, 4)


def test_a_game_never_classified_stays_pending_when_rarity_fails(tmp_path):
    db, steam = library(tmp_path, ('10',)), FakeSteam()
    steam.rarity['10'] = None
    assert sync(db, steam)['sem_classificacao'] == 1 and rows(db) == {}


def test_playtime_that_does_not_come_keeps_the_previous_value(tmp_path):
    db, steam = library(tmp_path), FakeSteam()
    sync(db, steam)
    steam.playtime = None
    sync(db, steam)
    assert (rows(db)['10']['minutos'], rows(db)['20']['minutos']) == (600, 30)
    steam.playtime = {'10': 900}
    sync(db, steam)
    assert (rows(db)['10']['minutos'], rows(db)['20']['minutos']) == (900, 30)


def test_a_refused_account_costs_one_request_and_changes_nothing(tmp_path):
    db, steam = library(tmp_path), FakeSteam()
    sync(db, steam)
    before = rows(db)
    steam.achieved.update({'10': 403, '20': 403})
    steam.calls.clear()
    sync(db, steam)
    assert steam.calls == ['GetPlayerAchievements'] and rows(db) == before


def test_two_steam_accounts_are_never_mixed(tmp_path):
    db, steam = library(tmp_path), FakeSteam()
    sync(db, steam)
    with db.connection() as conn:
        second = conn.execute("SELECT id FROM jogos WHERE id_externo='20'").fetchone()[0]
    steam.playtime = None
    sync(db, steam, account=ACCOUNT_B, game_id=second)
    stored = rows(db)
    assert set(stored) == {'20'} and stored['20']['conta'] == ACCOUNT_B['identificacao'] and stored['20']['minutos'] is None


def test_the_viewer_classifies_and_a_rarity_failure_there_keeps_what_was_stored(tmp_path, monkeypatch):
    steam = FakeSteam()
    monkeypatch.setattr(trophies, 'http_fetch', steam.fetch)
    with TestClient(create_app(tmp_path), client=('127.0.0.1', 5000)) as client:
        _, headers = profile(client)
        assert client.put('/api/trofeus/fontes/steam', headers=headers, json=ACCOUNT_A).status_code == 200
        game = client.post('/api/jogos', headers=headers, json={'nome': 'Dez', 'fonte_externa': 'steam', 'id_externo': '10'}).json()
        steam.rarity['10'] = None
        assert client.get(f'/api/trofeus/jogo/{game["id"]}', headers=headers).status_code == 200
        db = client.app.state.db
        assert rows(db) == {}
        steam.rarity['10'] = {'a': 5.0, 'b': 20.0, 'c': 80.0}
        body = client.get(f'/api/trofeus/jogo/{game["id"]}', headers=headers).json()
        assert 'classificacao' not in body and kinds(rows(db)['10']) == (1, 1, 1, 4) and rows(db)['10']['minutos'] is None
        assert [item['raridade'] for item in body['itens']] == [5.0, 20.0, 80.0, None], 'the failed answer was not kept in the cache'


def test_a_game_deleted_while_steam_is_being_asked_does_not_lose_the_sync(tmp_path):
    db, steam = library(tmp_path), FakeSteam()
    real = steam.fetch

    def fetch(url, *args, **kwargs):
        if 'GetOwnedGames' in url:  # a esta altura os jogos já foram lidos e nada foi gravado
            with db.connection() as conn:
                conn.execute("DELETE FROM jogos WHERE id_externo='20'")
        return real(url, *args, **kwargs)

    steam.fetch = fetch
    sync(db, steam)
    assert set(rows(db)) == {'10'}
    with db.connection() as conn:
        assert conn.execute("SELECT trofeus_obtidos FROM jogos WHERE id_externo='10'").fetchone()[0] == 3


def test_the_viewer_also_records_that_a_game_has_no_achievements(tmp_path, monkeypatch):
    steam = FakeSteam()
    monkeypatch.setattr(trophies, 'http_fetch', steam.fetch)
    with TestClient(create_app(tmp_path), client=('127.0.0.1', 5000)) as client:
        _, headers = profile(client)
        assert client.put('/api/trofeus/fontes/steam', headers=headers, json=ACCOUNT_A).status_code == 200
        games = {app: client.post('/api/jogos', headers=headers, json={'nome': f'J{app}', 'fonte_externa': 'steam', 'id_externo': app}).json() for app in ('10', '20')}
        db = client.app.state.db
        assert client.get(f'/api/trofeus/jogo/{games["10"]["id"]}', headers=headers).status_code == 200
        steam.achieved.update({'10': 400, '20': {'playerstats': {'success': False}}})
        for game in games.values():
            assert client.get(f'/api/trofeus/jogo/{game["id"]}', headers=headers).status_code == 409
        assert set(rows(db)) == {'10'} and kinds(rows(db)['10']) == (0, 0, 0, 0), 'certain answer replaces; a vague one records nothing'
        steam.achieved['20'] = {'playerstats': {'success': True}}
        client.get(f'/api/trofeus/jogo/{games["20"]["id"]}', headers=headers)
        assert kinds(rows(db)['20']) == (0, 0, 0, 0)
