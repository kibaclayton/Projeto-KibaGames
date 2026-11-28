"""Aba Guia: um documento por jogo, do dono do jogo, com versão para um aparelho não apagar o que outro escreveu."""
import json

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from nexus_backend import maintenance
from nexus_backend.api import create_app
from nexus_backend.database import MIGRATIONS, SCHEMA, SCHEMA_VERSION, Database
from nexus_backend.guides import Guia
from tests.test_api import profile

REFERENCE = 'https://mypst.com.br/guias/10-alan-wake-ii'


def sample(**changes):
    guide = {'lista': 'propria', 'resumo': {'dificuldade': 7, 'horas': 20, 'jogadas': 1, 'perdiveis': 'Nenhum', 'dificuldade_afeta': 'nao'},
             'introducao': 'Comece pela história.', 'link': REFERENCE,
             'etapas': [{'id': 'e1', 'titulo': '1ª etapa', 'texto': 'Jogue até trocar de personagem.', 'trofeus': [{'origem': 'propria', 'id': 't1', 'nome': 'Primeiro'}], 'feita': False}],
             'dicas': [{'origem': 'steam:620', 'id': 'ACH_A', 'nome': 'Começo', 'dica': 'Fale com o guarda.', 'perdivel': True}],
             'propria': [{'id': 't1', 'nome': 'Primeiro', 'descricao': '', 'obtida': False, 'perdivel': False, 'dica': ''}],
             'coletaveis': [{'id': 'c1', 'grupo': 'Capítulo 1', 'nome': 'Manuscrito', 'onde': 'Atrás da porta', 'pego': False}]}
    guide.update(changes)
    return guide


def test_migration_10_keeps_existing_data(tmp_path):
    db = Database(tmp_path)
    with db.connection() as conn:
        conn.executescript(SCHEMA)
        for target in range(2, 10):
            conn.execute('PRAGMA foreign_keys=OFF')
            conn.executescript(MIGRATIONS[target])
        conn.execute("INSERT INTO usuarios(nome,nome_chave,senha_hash) VALUES('Kiba','kiba','x')")
        conn.execute("INSERT INTO jogos(usuario_id,nome,nome_chave,plataforma,notas) VALUES(1,'Alan Wake II','alan wake ii','PS5','minhas notas')")
    db.initialize()
    with db.connection() as conn:
        assert conn.execute('PRAGMA user_version').fetchone()[0] == SCHEMA_VERSION == 10
        assert tuple(conn.execute('SELECT nome,notas FROM jogos').fetchone()) == ('Alan Wake II', 'minhas notas')
        assert conn.execute('SELECT count(*) FROM guias').fetchone()[0] == 0
        assert conn.execute('PRAGMA foreign_key_check').fetchall() == []


def test_a_complete_guide_is_accepted_and_an_empty_one_has_defaults():
    assert Guia.model_validate(sample()).link == REFERENCE
    empty = Guia()
    assert empty.lista == '' and empty.resumo.dificuldade is None and empty.etapas == [] and empty.coletaveis == []


@pytest.mark.parametrize('link', ['http://exemplo.com', 'javascript:alert(1)', 'https://usuario:senha@exemplo.com', 'https://exemplo .com', 'https://', 'ftp://exemplo.com'])
def test_only_plain_https_links_are_stored(link):
    with pytest.raises(ValidationError):
        Guia.model_validate(sample(link=link))


def step(index, **changes):
    return {'id': f'e{index}', 'titulo': 't', 'texto': '', 'trofeus': [], 'feita': False, **changes}


def item(index, **changes):
    return {'id': f'c{index}', 'grupo': '', 'nome': 'n', 'onde': '', 'pego': False, **changes}


@pytest.mark.parametrize('changes', [
    {'introducao': 'x' * 5001},
    {'resumo': {'dificuldade': 11}}, {'resumo': {'dificuldade': 0}}, {'resumo': {'jogadas': 0}},
    {'etapas': [step(i) for i in range(41)]}, {'etapas': [step(1, titulo='x' * 121)]}, {'etapas': [step(1, texto='x' * 5001)]},
    {'etapas': [step(1), step(1)]},
    {'dicas': [{'origem': 'steam:1', 'id': f'a{i}', 'nome': 'n'} for i in range(601)]},
    {'dicas': [{'origem': 'steam:1', 'id': 'a', 'nome': 'n'}, {'origem': 'steam:1', 'id': 'a', 'nome': 'n'}]},
    {'propria': [{'id': f't{i}', 'nome': 'n'} for i in range(301)]},
    {'coletaveis': [item(i) for i in range(1001)]}, {'coletaveis': [item(1, grupo='x' * 81)]}, {'coletaveis': [item(1, onde='x' * 501)]},
    {'coletaveis': [item(1), item(1)]},
    {'coletaveis': [item(i, onde='x' * 500) for i in range(1000)], 'etapas': [step(i, texto='x' * 5000) for i in range(40)]},
])
def test_limits_and_repeated_ids_are_refused(changes):
    with pytest.raises(ValidationError):
        Guia.model_validate(sample(**changes))


def test_the_same_achievement_id_may_exist_in_two_origins():
    tips = [{'origem': 'steam:1', 'id': 'a', 'nome': 'n'}, {'origem': 'steam:2', 'id': 'a', 'nome': 'n'}]
    assert len(Guia.model_validate(sample(dicas=tips)).dicas) == 2


@pytest.fixture
def library(tmp_path):
    app = create_app(tmp_path)
    with TestClient(app, client=('127.0.0.1', 5000)) as client:
        _, owner = profile(client)
        _, other = profile(client, 'Juan')
        game = client.post('/api/jogos', headers=owner, json={'nome': 'Alan Wake II'}).json()
        yield {'app': app, 'client': client, 'owner': owner, 'other': other, 'url': f'/api/jogos/{game["id"]}/guia', 'game': game['id']}


def save(library, version, guide=None, who='owner'):
    return library['client'].put(library['url'], headers=library[who], json={'versao': version, 'guia': guide or sample()})


def test_empty_then_saved(library):
    first = library['client'].get(library['url'], headers=library['owner']).json()
    assert first['versao'] == 0 and first['atualizado'] is None and first['guia']['etapas'] == []
    saved = save(library, 0)
    assert saved.status_code == 200, saved.text
    assert saved.json()['versao'] == 1 and saved.json()['atualizado']
    assert library['client'].get(library['url'], headers=library['owner']).json()['guia'] == saved.json()['guia']


def test_another_profile_cannot_read_or_write_it(library):
    save(library, 0)
    assert library['client'].get(library['url'], headers=library['other']).status_code == 404
    assert save(library, 1, who='other').status_code == 404
    assert library['client'].get(library['url']).status_code == 401


def test_a_stale_version_changes_nothing(library):
    save(library, 0)
    stale = save(library, 0, sample(introducao='por cima'))
    assert stale.status_code == 409 and 'outro aparelho' in stale.json()['detail']
    assert library['client'].get(library['url'], headers=library['owner']).json()['guia']['introducao'] == 'Comece pela história.'
    assert save(library, 5, sample(introducao='futuro')).status_code == 409


def test_deleting_the_game_deletes_the_guide(library):
    save(library, 0)
    assert library['client'].delete(f'/api/jogos/{library["game"]}', headers=library['owner']).status_code == 204
    with library['app'].state.db.connection() as conn:
        assert conn.execute('SELECT count(*) FROM guias').fetchone()[0] == 0


def test_backup_and_restore_keep_the_guide(library):
    save(library, 0)
    db = library['app'].state.db
    backup = maintenance.create_backup(db)
    save(library, 1, sample(introducao='depois do backup'))
    maintenance.restore_backup(db, backup['nome'])
    with db.connection() as conn:
        stored = json.loads(conn.execute('SELECT conteudo FROM guias').fetchone()[0])
    assert stored['introducao'] == 'Comece pela história.'


def test_a_backup_made_before_the_guide_existed_can_still_be_restored(library, monkeypatch):
    db = library['app'].state.db
    with db.connection() as conn:  # volta o banco ao formato 9, sem a tabela do guia
        conn.executescript('BEGIN; DROP TABLE guias; PRAGMA user_version = 9; COMMIT;')
    old = maintenance.create_backup(db)
    db.initialize()
    assert save(library, 0).status_code == 200
    maintenance.restore_backup(db, old['nome'])
    with db.connection() as conn:
        assert conn.execute('PRAGMA user_version').fetchone()[0] == SCHEMA_VERSION
        assert conn.execute('SELECT count(*) FROM guias').fetchone()[0] == 0
        assert conn.execute("SELECT count(*) FROM jogos WHERE nome='Alan Wake II'").fetchone()[0] == 1


def test_the_guide_does_not_need_the_trophy_permission_and_never_touches_the_game_counts(library):
    with library['app'].state.db.connection() as conn:
        conn.execute("""UPDATE usuarios SET permissoes='{"trofeus": false, "importar": false}' WHERE id=2""")
    game = library['client'].post('/api/jogos', headers=library['other'], json={'nome': 'Manual', 'trofeus_obtidos': 2, 'trofeus_total': 9}).json()
    url = f'/api/jogos/{game["id"]}/guia'
    assert library['client'].put(url, headers=library['other'], json={'versao': 0, 'guia': sample()}).status_code == 200
    after = library['client'].get(f'/api/jogos/{game["id"]}', headers=library['other']).json()
    assert (after['trofeus_obtidos'], after['trofeus_total']) == (2, 9)
