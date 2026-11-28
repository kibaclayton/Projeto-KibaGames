"""Ranking dos níveis: quem aparece, em que ordem, o que é entregue, quem pode pedir e o que deixa de contar."""
import io
import json

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from nexus_backend import rankings
from nexus_backend.api import create_app
from tests.test_api import image_bytes, profile

ACCOUNT = '76561198000000001'
PSN = '/api/trofeus/psn'


def totals(platina=0, ouro=0, prata=0, bronze=0):
    return {'platina': platina, 'ouro': ouro, 'prata': prata, 'bronze': bronze}


def board(client, headers, side='psn'):
    answer = client.get(f'/api/trofeus/ranking?lado={side}', headers=headers)
    assert answer.status_code == 200, answer.text
    return answer.json()


def permissions(client, user_id, **values):
    with client.app.state.db.connection() as conn:
        conn.execute('UPDATE usuarios SET permissoes=? WHERE id=?', (json.dumps(values), user_id))


def steam_game(client, headers, user_id, name, app_id, counts, total, minutes=None, account=ACCOUNT, stamp='2026-11-28T10:00:00+00:00'):
    game = client.post('/api/jogos', headers=headers, json={'nome': name, 'fonte_externa': 'steam', 'id_externo': app_id}).json()
    with client.app.state.db.connection() as conn:
        rankings.record_steam(conn, user_id, game['id'], app_id, account, dict(zip(('ouro', 'prata', 'bronze'), counts)), total, minutes, stamp)
    return game


def link(root, user_id, account):
    (root / f'steam-perfil-{user_id}.json').write_text(json.dumps({'api_key': 'ABCDEF0123456789ABCDEF0123456789', 'identificacao': account}), encoding='utf-8')


def test_a_profile_with_nothing_sees_level_one_and_an_empty_board(tmp_path):
    with TestClient(create_app(tmp_path), client=('127.0.0.1', 1)) as client:
        _, headers = profile(client)
        for side in ('psn', 'steam'):
            body = board(client, headers, side)
            assert body['itens'] == [] and body['meu']['nivel'] == 1 and body['meu']['faixa'] == 'Bronze 1' and body['meu']['total'] == 0
        assert board(client, headers)['meus_totais'] is None and board(client, headers)['steam'] is None
        assert board(client, headers, 'steam')['steam'] == {'vinculada': False, 'pode_sincronizar': True, 'pendentes': 0}
        assert client.get('/api/trofeus/ranking?lado=xbox', headers=headers).status_code == 422


def test_playstation_totals_give_the_level_order_the_board_and_zeros_remove(tmp_path):
    with TestClient(create_app(tmp_path), client=('127.0.0.1', 1)) as client:
        first, headers = profile(client, 'Clayton')
        second, other = profile(client, 'Juan')
        saved = client.put(PSN, headers=headers, json=totals(310, 1404, 3676, 10780))
        assert saved.status_code == 200, saved.text
        assert (saved.json()['pontos'], saved.json()['nivel'], saved.json()['faixa'], saved.json()['total']) == (491340, 611, 'Ouro 1', 16170)
        client.put(PSN, headers=other, json=totals(bronze=10))
        body = board(client, headers)
        assert [(r['posicao'], r['nome'], r['eu']) for r in body['itens']] == [(1, 'Clayton', True), (2, 'Juan', False)]
        assert body['meus_totais']['platina'] == 310 and body['meus_totais']['atualizado']
        assert set(body['itens'][0]) == {'posicao', 'id', 'nome', 'tem_avatar', 'eu', 'atualizado', 'nivel', 'faixa', 'pontos', 'no_nivel', 'proximo', 'platina', 'ouro', 'prata', 'bronze', 'total'}
        assert '@' not in json.dumps(body), 'no e-mail anywhere'
        client.put(PSN, headers=headers, json=totals())
        assert [r['nome'] for r in board(client, headers)['itens']] == ['Juan'] and board(client, headers)['meus_totais'] is None


def test_ties_break_by_platinum_then_gold_then_silver_then_name(tmp_path):
    with TestClient(create_app(tmp_path), client=('127.0.0.1', 1)) as client:
        # todos com 300 pontos
        entries = {'Zeca': totals(platina=1), 'Beto': totals(ouro=3, prata=1), 'Duda': totals(prata=10), 'Caio': totals(bronze=20), 'Ana': totals(bronze=20)}
        headers = {}
        for name, counts in entries.items():
            _, headers[name] = profile(client, name)
            assert client.put(PSN, headers=headers[name], json=counts).status_code == 200
        assert [r['nome'] for r in board(client, headers['Ana'])['itens']] == ['Zeca', 'Beto', 'Duda', 'Ana', 'Caio']


@pytest.mark.parametrize('bad', [{'platina': -1}, {'ouro': 1.5}, {'prata': 1000001}, {'bronze': ''}, {'bronze': '7'}, {'platina': None}, {'extra': 1}])
def test_invalid_playstation_totals_are_refused(tmp_path, bad):
    with TestClient(create_app(tmp_path), client=('127.0.0.1', 1)) as client:
        _, headers = profile(client)
        assert client.put(PSN, headers=headers, json={**totals(), **bad}).status_code == 422
        assert client.put(PSN, headers=headers, json={'platina': 1}).status_code == 422, 'all four are required'
        assert board(client, headers)['itens'] == []


def test_only_active_profiles_with_the_trophy_permission_and_an_email_name_is_cut(tmp_path):
    with TestClient(create_app(tmp_path), client=('127.0.0.1', 1)) as client:
        admin, headers = profile(client, 'Clayton')
        blocked, h_blocked = profile(client, 'Bloqueado')
        hidden, h_hidden = profile(client, 'SemTrofeus')
        _, h_mail = profile(client, 'alguem@exemplo.com')
        for each in (h_blocked, h_hidden, h_mail):
            client.put(PSN, headers=each, json=totals(bronze=1))
        with client.app.state.db.connection() as conn:
            conn.execute("UPDATE usuarios SET situacao='bloqueado' WHERE id=?", (blocked['id'],))
        permissions(client, hidden['id'], trofeus=False)
        body = board(client, headers)
        assert [r['nome'] for r in body['itens']] == ['alguem'] and 'exemplo.com' not in json.dumps(body)


def test_the_three_routes_require_login_and_the_trophy_permission_but_not_import(tmp_path):
    app = create_app(tmp_path)
    with TestClient(app, client=('127.0.0.1', 1)) as local, TestClient(app, client=('192.168.15.50', 1)) as phone:
        profile(local, 'Clayton')
        member, headers = profile(local, 'Juan')
        calls = (('GET', '/api/trofeus/ranking?lado=psn', None), ('PUT', PSN, totals(bronze=2)), ('GET', f'/api/trofeus/ranking/{member["id"]}/avatar', None))
        for method, path, body in calls:
            assert phone.request(method, path, json=body).status_code == 401, path
        permissions(local, member['id'], trofeus=False)
        for method, path, body in calls:
            assert phone.request(method, path, headers=headers, json=body).status_code == 403, path
        permissions(local, member['id'], trofeus=True, importar=False)
        assert phone.put(PSN, headers=headers, json=totals(bronze=2)).status_code == 200
        assert board(phone, headers)['itens'][0]['nome'] == 'Juan', 'works from another device once logged in'
        assert board(phone, headers, 'steam')['steam']['pode_sincronizar'] is False


def test_the_ranking_photo_is_served_only_for_who_is_on_a_board(tmp_path):
    app = create_app(tmp_path)
    with TestClient(app, client=('127.0.0.1', 1)) as local, TestClient(app, client=('192.168.15.50', 1)) as phone:
        admin, headers = profile(local, 'Clayton')
        member, other = profile(local, 'Juan')
        avatar = local.post('/api/imagens?tipo=avatar', headers=other, content=image_bytes()).json()['id']
        assert local.put('/api/conta/avatar', headers=other, json={'imagem_id': avatar}).status_code == 200
        path = f'/api/trofeus/ranking/{member["id"]}/avatar'
        assert phone.get(path, headers=headers).status_code == 404, 'not on any board yet'
        local.put(PSN, headers=other, json=totals(bronze=1))
        photo = phone.get(path, headers=headers)
        assert photo.status_code == 200 and photo.headers['content-type'] == 'image/webp'
        assert Image.open(io.BytesIO(photo.content)).size[0] < 600, 'only the thumbnail'
        assert board(phone, headers)['itens'][0]['tem_avatar'] is True
        assert phone.get(f'/api/imagens/{avatar}', headers=headers).status_code == 404, 'the image itself stays private'
        assert phone.get(f'/api/trofeus/ranking/{admin["id"]}/avatar', headers=headers).status_code == 404


def test_steam_board_sums_trophies_platinum_completion_and_hours(tmp_path):
    with TestClient(create_app(tmp_path), client=('127.0.0.1', 1)) as client:
        user, headers = profile(client)
        steam_game(client, headers, user['id'], 'Completo', '10', (1, 0, 2), 3, 120)
        steam_game(client, headers, user['id'], 'Parcial', '20', (0, 1, 0), 7, 60)
        steam_game(client, headers, user['id'], 'Nada ainda', '30', (0, 0, 0), 50, 600)
        steam_game(client, headers, user['id'], 'Sem conquistas', '40', (0, 0, 0), 0, None)
        row = board(client, headers, 'steam')['itens'][0]
        assert (row['platina'], row['ouro'], row['prata'], row['bronze'], row['total']) == (1, 1, 1, 2, 5)
        assert row['pontos'] == 300 + 90 + 30 + 30
        assert row['completude'] == 40.0, '4 of 10 over games with at least one earned'
        assert row['minutos'] == 780
        assert board(client, headers)['itens'] == [], 'steam never reaches the PlayStation board'


def test_removed_relinked_repeated_and_other_account_games_do_not_count(tmp_path):
    with TestClient(create_app(tmp_path), client=('127.0.0.1', 1)) as client:
        user, headers = profile(client)
        first = steam_game(client, headers, user['id'], 'Um', '10', (0, 0, 1), 4, 100, stamp='2026-11-27T10:00:00+00:00')
        steam_game(client, headers, user['id'], 'Um de novo', '10', (0, 0, 2), 4, 100)
        second = steam_game(client, headers, user['id'], 'Dois', '20', (1, 0, 0), 4, 50)
        row = board(client, headers, 'steam')['itens'][0]
        assert (row['bronze'], row['ouro'], row['minutos']) == (2, 1, 150), 'the same Steam game counts once, newest first'
        assert client.patch(f'/api/jogos/{second["id"]}', headers=headers, json={'id_externo': '999'}).status_code == 200
        assert board(client, headers, 'steam')['itens'][0]['ouro'] == 0
        assert board(client, headers, 'steam')['steam']['pendentes'] == 1
        assert client.delete(f'/api/jogos/{first["id"]}', headers=headers).status_code == 204
        assert board(client, headers, 'steam')['itens'][0]['bronze'] == 2
        link(tmp_path, user['id'], '76561198000000009')
        body = board(client, headers, 'steam')
        assert body['itens'] == [] and body['meu']['total'] == 0 and body['steam']['vinculada'] is True, 'another account is linked: old data stops counting'
        link(tmp_path, user['id'], ACCOUNT)
        assert board(client, headers, 'steam')['itens'][0]['bronze'] == 2


def test_a_repeated_game_without_playtime_does_not_erase_the_known_hours(tmp_path):
    with TestClient(create_app(tmp_path), client=('127.0.0.1', 1)) as client:
        user, headers = profile(client)
        steam_game(client, headers, user['id'], 'Um', '10', (0, 0, 1), 4, 600, stamp='2026-11-27T10:00:00+00:00')
        steam_game(client, headers, user['id'], 'Um de novo', '10', (0, 0, 2), 4, None)
        row = board(client, headers, 'steam')['itens'][0]
        assert (row['bronze'], row['minutos']) == (2, 600)


def test_recording_a_game_that_no_longer_exists_changes_nothing(tmp_path):
    with TestClient(create_app(tmp_path), client=('127.0.0.1', 1)) as client:
        user, headers = profile(client)
        steam_game(client, headers, user['id'], 'Fica', '10', (0, 0, 1), 4, 5)
        with client.app.state.db.connection() as conn:
            rankings.record_steam(conn, user['id'], 999, '20', '76561198000000009', {'ouro': 1, 'prata': 0, 'bronze': 0}, 3, 1, '2026-11-28T10:00:00+00:00')
        assert board(client, headers, 'steam')['itens'][0]['bronze'] == 1, 'nor does it drop the other account'
