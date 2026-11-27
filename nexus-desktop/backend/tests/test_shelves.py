"""Prateleiras (situação), filtro por plataforma, números do Início e o sorteio "O que jogar agora?"."""
from fastapi.testclient import TestClient
from nexus_backend.api import create_app
from tests.test_api import profile


def login(client, name='Clayton'):
    return profile(client, name)[1]


def names(client, headers, **params):
    return sorted(g['nome'] for g in client.get('/api/jogos', headers=headers, params=params).json()['itens'])


def add(client, headers, nome, **extra):
    response = client.post('/api/jogos', headers=headers, json={'nome': nome, **extra})
    assert response.status_code == 201, response.text
    return response.json()['id']


def test_shelves_follow_the_status_or_fall_back_to_the_progress(tmp_path):
    with TestClient(create_app(tmp_path)) as client:
        headers = login(client)
        add(client, headers, 'Novo')
        add(client, headers, 'Meio', progresso=40)
        add(client, headers, 'Jornada', ainda_jogando=True)
        add(client, headers, 'Fim', progresso=100)
        add(client, headers, 'Marcado zerado', status_avancado='Concluído', progresso=60)
        add(client, headers, 'Parado', status_avancado='Pausado', progresso=40, plataforma='PS5')
        add(client, headers, 'Larguei', status_avancado='Abandonado', progresso=100)
        add(client, headers, 'Quero comprar', status_avancado='Desejo')
        assert names(client, headers, situacao='quero') == ['Novo']
        assert names(client, headers, situacao='jogando') == ['Jornada', 'Meio']
        assert names(client, headers, situacao='zerado') == ['Fim', 'Marcado zerado']
        assert names(client, headers, situacao='pausado') == ['Parado']
        assert names(client, headers, situacao='abandonado') == ['Larguei'], 'an explicit status wins over 100% progress'
        assert names(client, headers, situacao='desejo') == ['Quero comprar']
        assert names(client, headers, plataforma='PS5') == ['Parado'] and names(client, headers, plataforma='PS5', situacao='zerado') == []
        assert client.get('/api/jogos', headers=headers, params={'situacao': 'tudo'}).status_code == 422
        summary = client.get('/api/resumo', headers=headers).json()
        assert summary['situacoes'] == {'jogando': 2, 'quero': 1, 'pausado': 1, 'zerado': 2, 'abandonado': 1, 'desejo': 1}
        assert summary['plataformas'] == ['PC', 'PS5'] and summary['total'] == 8


def test_summary_adds_hours_and_trophies_per_profile(tmp_path):
    with TestClient(create_app(tmp_path)) as client:
        mine = login(client)
        other = login(client, 'Outra')
        add(client, mine, 'A', minutos_jogados=90, trofeus_obtidos=10, trofeus_total=10)
        add(client, mine, 'B', minutos_jogados=30, trofeus_obtidos=1, trofeus_total=5)
        add(client, other, 'Alheio', minutos_jogados=999)
        summary = client.get('/api/resumo', headers=mine).json()
        assert (summary['minutos'], summary['trofeus_obtidos'], summary['trofeus_total'], summary['platinados']) == (120, 11, 15, 1)
        empty = client.get('/api/resumo', headers=login(client, 'Vazio')).json()
        assert empty['total'] == 0 and empty['minutos'] == 0 and set(empty['situacoes'].values()) == {0} and empty['plataformas'] == []


def test_suggestion_only_draws_backlog_or_paused_games_and_filters_by_time(tmp_path):
    with TestClient(create_app(tmp_path)) as client:
        headers = login(client)
        assert client.get('/api/sugestao', headers=headers).json() == {'jogo': None, 'candidatos': 0, 'com_tempo': 0}
        short = add(client, headers, 'Curto', ficha={'tempo_historia': 300})
        long = add(client, headers, 'Longo', status_avancado='Pausado', ficha={'tempo_historia': 4000})
        add(client, headers, 'Já zerado', progresso=100, ficha={'tempo_historia': 100})
        add(client, headers, 'Desejado', status_avancado='Desejo')
        drawn = client.get('/api/sugestao', headers=headers).json()
        assert drawn['jogo']['id'] in (short, long) and drawn['candidatos'] == 2 and drawn['com_tempo'] == 2
        assert client.get('/api/sugestao', headers=headers, params={'tempo': 'curto'}).json()['jogo']['id'] == short
        assert client.get('/api/sugestao', headers=headers, params={'tempo': 'longo'}).json()['jogo']['id'] == long
        assert client.get('/api/sugestao', headers=headers, params={'tempo': 'medio'}).json()['jogo'] is None
        for _ in range(8):
            assert client.get('/api/sugestao', headers=headers, params={'exceto': short}).json()['jogo']['id'] == long
        assert client.get('/api/sugestao', headers=headers, params={'tempo': 'curto', 'exceto': short}).json()['jogo']['id'] == short, 'with no alternative the same game comes back'
        assert client.get('/api/sugestao').status_code == 401


def test_adult_results_are_hidden_unless_the_search_asks_for_them():
    from nexus_backend import covers
    found = [{'fonte': 'steam', 'id': str(i), 'titulo': title, 'plataformas': ['Windows']} for i, title in enumerate(['Celeste', 'Celeste & Luna: Hentai Puzzle 18+', 'Sexy Beach', 'Sussex Farm', 'Quebra-cabeça +18'])]
    original = covers.SOURCES['steam']
    covers.SOURCES['steam'] = lambda name, fetch_json=None: list(found)
    try:
        assert [i['titulo'] for i in covers.search_covers('celeste', ('steam',))['itens']] == ['Celeste', 'Sussex Farm']
        assert len(covers.search_covers('hentai', ('steam',))['itens']) == 5
    finally:
        covers.SOURCES['steam'] = original
