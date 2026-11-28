"""Catálogo de avatares: artes locais, filtros, paginação e isolamento por perfil."""
from fastapi.testclient import TestClient
from nexus_backend.api import create_app
from tests.test_api import image_bytes, profile


def test_avatar_catalog_is_private_filters_shelves_and_paginates(tmp_path):
    with TestClient(create_app(tmp_path)) as client:
        _, mine = profile(client)
        _, other = profile(client, 'Outro')
        cover = client.post('/api/imagens?tipo=capa', headers=mine, content=image_bytes()).json()['id']
        background = client.post('/api/imagens?tipo=fundo', headers=mine, content=image_bytes()).json()['id']
        other_cover = client.post('/api/imagens?tipo=capa', headers=other, content=image_bytes()).json()['id']
        for body in (
            {'nome': 'Alan Wake', 'capa_id': cover, 'favorito': True, 'progresso': 50},
            {'nome': 'Zelda', 'capa_id': cover, 'status_avancado': 'Desejo'},
            {'nome': 'Élden Ring', 'fundo_id': background, 'status_avancado': 'Na fila'},
            {'nome': '100% Hero', 'capa_id': cover, 'progresso': 100},
            {'nome': 'Sem imagem'},
        ):
            assert client.post('/api/jogos', headers=mine, json=body).status_code == 201
        client.post('/api/jogos', headers=other, json={'nome': 'Jogo privado', 'capa_id': other_cover})
        path = '/api/avatares/jogos'
        assert client.get(path).status_code == 401
        all_art = client.get(path, headers=mine).json()
        assert all_art['total'] == 4
        assert all_art['itens'][0]['nome'] == 'Alan Wake', 'favorites come first'
        assert set(all_art['itens'][0]) == {'id', 'nome', 'plataforma', 'capa_id', 'fundo_id', 'favorito', 'situacao'}
        def names(**params):
            return [item['nome'] for item in client.get(path, headers=mine, params=params).json()['itens']]
        assert set(names(categoria='biblioteca')) == {'Alan Wake', 'Élden Ring', '100% Hero'}
        assert set(names(categoria='quero')) == {'Zelda', 'Élden Ring'}
        assert names(categoria='favoritos') == ['Alan Wake']
        assert names(busca='elden') == ['Élden Ring']
        assert names(busca='%') == ['100% Hero'], 'LIKE metacharacters are literal'
        assert names(busca="' OR 1=1 --") == []
        pages = [client.get(path, headers=mine, params={'limite': 2, 'pagina': page}).json() for page in (1, 2)]
        assert all(page['total'] == 4 for page in pages)
        assert len({item['id'] for page in pages for item in page['itens']}) == 4
        assert client.get(path, headers=mine, params={'limite': 37}).status_code == 422
        assert client.get(path, headers=mine, params={'categoria': 'invalida'}).status_code == 422
        assert [item['nome'] for item in client.get(path, headers=other).json()['itens']] == ['Jogo privado']


def test_using_game_art_as_avatar_preserves_the_original_cover(tmp_path):
    with TestClient(create_app(tmp_path)) as client:
        _, headers = profile(client)
        cover = client.post('/api/imagens?tipo=capa', headers=headers, content=image_bytes((400, 600))).json()['id']
        game = client.post('/api/jogos', headers=headers, json={'nome': 'Minha aventura', 'capa_id': cover}).json()
        original = client.get(f'/api/imagens/{cover}?miniatura=false', headers=headers).content
        saved = client.post('/api/imagens?tipo=avatar&x=0&y=0&largura=400&altura=400', headers=headers, content=original)
        assert saved.status_code == 201, saved.text
        avatar = saved.json()['id']
        assert client.put('/api/conta/avatares/1', headers=headers, json={'imagem_id': avatar}).status_code == 200
        assert client.put('/api/conta/avatar', headers=headers, json={'imagem_id': avatar}).status_code == 200
        assert client.get(f'/api/jogos/{game["id"]}', headers=headers).json()['capa_id'] == cover
        assert client.get(f'/api/imagens/{cover}?miniatura=false', headers=headers).content == original
