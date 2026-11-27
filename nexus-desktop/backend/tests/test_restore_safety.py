"""A restauração troca o banco e as imagens da biblioteca. Estes testes quebram cada etapa dessa troca e exigem que a
biblioteca volte exatamente ao que era, ou que pelo menos nenhuma cópia boa seja apagada.
"""
from contextlib import closing
import hashlib
import json
import os
from pathlib import Path
import sqlite3

import pytest
from fastapi.testclient import TestClient

from nexus_backend import maintenance
from nexus_backend.api import create_app
from nexus_backend.database import Database
from nexus_backend.runtime import import_previous_data

from tests.test_maintenance import image_bytes, profile, seed

JOURNAL = '.restauracao-em-andamento.json'

# Cada movimento da troca, reconhecido pela origem e pelo destino. Os movimentos que desfazem a troca não entram aqui.
STEPS = {
    'guardar-imagens': lambda source, target: source.name == 'images' and target.name.startswith('.anterior-'),
    'guardar-banco': lambda source, target: source.name == 'nexus.sqlite3' and target.name.startswith('.anterior-'),
    'colocar-banco': lambda source, target: source.name == 'nexus.sqlite3' and source.parent.name.startswith('.restaurando-'),
    'colocar-imagens': lambda source, target: source.name == 'images' and source.parent.name.startswith('.restaurando-'),
}


class Crash(BaseException):
    """O programa morreu: nada depois deste ponto chega a rodar."""


def library(root: Path) -> dict:
    with closing(sqlite3.connect(root / 'nexus.sqlite3')) as conn:
        games = [row[0] for row in conn.execute('SELECT nome FROM jogos ORDER BY nome')]
        users = [row[0] for row in conn.execute('SELECT nome FROM usuarios ORDER BY id')]
    images = {p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in (root / 'images').glob('*')}
    return {'jogos': games, 'perfis': users, 'imagens': images}


def leftovers(root: Path) -> list[str]:
    return sorted(p.name for p in root.iterdir() if p.name.startswith(('.anterior-', '.restaurando-', '.descartar-', '.restauracao-')))


def prepare(client):
    """Faz um backup e depois muda a biblioteca, para que o estado atual e o do backup sejam diferentes."""
    headers = profile(client)
    seed(client, headers)
    backup = client.post('/api/manutencao/backups', headers=headers).json()['nome']
    cover = client.post('/api/imagens?tipo=capa', headers=headers, content=image_bytes('#102030')).json()['id']
    client.post('/api/jogos', headers=headers, json={'nome': 'Criado depois do backup', 'capa_id': cover})
    return headers, backup


def open_client(root: Path):
    return TestClient(create_app(root), client=('127.0.0.1', 1), raise_server_exceptions=False)


def restore(client, headers, backup):
    return client.post(f'/api/manutencao/backups/{backup}/restaurar', headers=headers)


def fail_on(monkeypatch, step, error=None, times=None):
    """Faz o movimento `step` falhar: sempre, ou só nas primeiras `times` tentativas."""
    real, calls = os.replace, []

    def replace(source, target):
        if STEPS[step](Path(source), Path(target)) and (times is None or len(calls) < times):
            calls.append(step)
            raise error or PermissionError(13, 'arquivo em uso por outro processo')
        return real(source, target)

    monkeypatch.setattr(os, 'replace', replace)
    return calls


def assert_untouched(client, headers, root, before):
    assert library(root) == before
    assert client.get('/api/manutencao/backups', headers=headers).status_code == 200, 'a sessão continua valendo'
    assert library(root) == before, 'abrir a lista de backups não muda a biblioteca'
    assert leftovers(root) == []
    assert client.get('/api/manutencao/integridade', headers=headers).json()['ok'] is True


@pytest.mark.parametrize('step', list(STEPS))
def test_a_failure_in_any_step_of_the_swap_leaves_the_library_as_it_was(tmp_path, monkeypatch, step):
    with open_client(tmp_path) as client:
        headers, backup = prepare(client)
        before = library(tmp_path)
        calls = fail_on(monkeypatch, step)
        answer = restore(client, headers, backup)
        monkeypatch.undo()
        assert calls, 'a etapa simulada foi alcançada'
        assert answer.status_code == 503, answer.text
        assert 'continua como estava' in answer.json()['detail']
        assert_untouched(client, headers, tmp_path, before)


def test_a_restored_database_that_cannot_be_opened_is_undone(tmp_path, monkeypatch):
    with open_client(tmp_path) as client:
        headers, backup = prepare(client)
        before = library(tmp_path)

        def broken(self):
            raise sqlite3.OperationalError('migração quebrada')

        monkeypatch.setattr(Database, 'initialize', broken)
        answer = restore(client, headers, backup)
        monkeypatch.undo()
        assert answer.status_code == 503 and 'continua como estava' in answer.json()['detail'], answer.text
        assert_untouched(client, headers, tmp_path, before)


@pytest.mark.skipif(os.name != 'nt', reason='só o Windows recusa renomear um arquivo aberto')
def test_a_database_held_open_by_someone_else_does_not_cost_the_images(tmp_path):
    """O gatilho real: no Windows o banco aberto por outra conexão não pode ser renomeado."""
    with open_client(tmp_path) as client:
        headers, backup = prepare(client)
        before = library(tmp_path)
        with closing(sqlite3.connect(tmp_path / 'nexus.sqlite3')) as holder:
            holder.execute('SELECT count(*) FROM jogos').fetchone()
            answer = restore(client, headers, backup)
        assert answer.status_code == 503, answer.text
        assert_untouched(client, headers, tmp_path, before)


@pytest.mark.parametrize('step', list(STEPS))
def test_a_file_that_is_busy_for_a_moment_does_not_stop_the_restore(tmp_path, monkeypatch, step):
    with open_client(tmp_path) as client:
        headers, backup = prepare(client)
        calls = fail_on(monkeypatch, step, times=2)
        answer = restore(client, headers, backup)
        monkeypatch.undo()
        assert len(calls) == 2
        assert answer.status_code == 200, answer.text
        assert library(tmp_path)['jogos'] == ['Alan Wake 2']
        assert leftovers(tmp_path) == []


def test_a_database_busy_with_unsaved_pages_stops_the_restore_before_anything_moves(tmp_path, monkeypatch):
    """Se o SQLite não consegue passar o diário (WAL) para o banco, apagar o diário perderia dados."""
    with open_client(tmp_path) as client:
        headers, backup = prepare(client)
        moved = []
        real = os.replace
        monkeypatch.setattr(os, 'replace', lambda s, t: (moved.append(Path(s).name) if Path(t).name.startswith('.anterior-') else None, real(s, t))[1])
        with closing(sqlite3.connect(tmp_path / 'nexus.sqlite3', isolation_level=None)) as reader:
            reader.execute('BEGIN')
            reader.execute('SELECT count(*) FROM jogos').fetchone()
            client.post('/api/jogos', headers=headers, json={'nome': 'Gravado com alguém lendo'})
            before = library(tmp_path)
            answer = restore(client, headers, backup)
            reader.execute('ROLLBACK')
        monkeypatch.undo()
        assert answer.status_code == 503 and 'ocupad' in answer.json()['detail'], answer.text
        assert moved == [], 'nada foi movido'
        assert_untouched(client, headers, tmp_path, before)


@pytest.mark.parametrize('step', list(STEPS))
def test_closing_the_program_in_the_middle_of_the_swap_is_undone_on_the_next_start(tmp_path, monkeypatch, step):
    with open_client(tmp_path) as client:
        headers, backup = prepare(client)
        before = library(tmp_path)
        fail_on(monkeypatch, step, error=Crash())

        def died(*args, **kwargs):
            raise Crash()

        monkeypatch.setattr(maintenance, '_undo_swap', died)  # um programa morto não desfaz nada
        with pytest.raises(BaseException):
            maintenance.restore_backup(Database(tmp_path), backup)
        monkeypatch.undo()
        assert (tmp_path / JOURNAL).is_file(), 'o registro da troca ficou no disco'
    with open_client(tmp_path) as client:
        assert library(tmp_path) == before
        assert leftovers(tmp_path) == []
        login = client.post('/api/sessao', json={'perfil_id': 1, 'senha': 'senha-teste-123'})
        assert login.status_code == 200, login.text


def test_when_undoing_also_fails_nothing_is_deleted_and_the_next_start_recovers(tmp_path, monkeypatch):
    with open_client(tmp_path) as client:
        headers, backup = prepare(client)
        before = library(tmp_path)
        real = os.replace

        def stuck(source, target):
            source, target = Path(source), Path(target)
            if STEPS['colocar-banco'](source, target) or (source.name.startswith('.anterior-') and target.name == 'images'):
                raise PermissionError(13, 'arquivo em uso por outro processo')
            return real(source, target)

        monkeypatch.setattr(os, 'replace', stuck)
        answer = restore(client, headers, backup)
        monkeypatch.undo()
        assert answer.status_code == 503, answer.text
        assert 'abra o Nexus de novo' in answer.json()['detail']
        assert (tmp_path / JOURNAL).is_file()
        kept = list(tmp_path.glob('.anterior-*-images'))
        assert len(kept) == 1
        originals = {p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in kept[0].glob('*')}
        assert originals == before['imagens']
        maintenance.list_backups(Database(tmp_path))
        assert kept[0].is_dir() and {p.name for p in kept[0].glob('*')} == set(before['imagens']), 'a limpeza não toca na única cópia'
    with open_client(tmp_path):
        assert library(tmp_path) == before
        assert leftovers(tmp_path) == []


def test_an_unreadable_record_of_the_swap_stops_the_start_and_keeps_every_file(tmp_path):
    with open_client(tmp_path) as client:
        profile(client)
    (tmp_path / JOURNAL).write_text('{cortado', encoding='utf-8')
    os.replace(tmp_path / 'nexus.sqlite3', tmp_path / '.anterior-20260101-000000.sqlite3')
    with pytest.raises(maintenance.RestoreError):
        with open_client(tmp_path):
            pass
    assert not (tmp_path / 'nexus.sqlite3').exists(), 'nenhuma biblioteca vazia é criada por cima'
    assert (tmp_path / '.anterior-20260101-000000.sqlite3').is_file() and (tmp_path / JOURNAL).is_file()


@pytest.mark.parametrize('moment', ['preparando', 'trocando'])
def test_listing_backups_during_a_restore_does_not_delete_its_files(tmp_path, monkeypatch, moment):
    with open_client(tmp_path) as client:
        headers, backup = prepare(client)
        seen = []

        def someone_lists():
            seen.append(moment)
            maintenance.list_backups(Database(tmp_path))

        if moment == 'preparando':
            real_validate = maintenance.validate_backup

            def validate_then_list(path, destination):
                manifest = real_validate(path, destination)
                someone_lists()
                return manifest

            monkeypatch.setattr(maintenance, 'validate_backup', validate_then_list)
        else:
            real = os.replace

            def list_then_replace(source, target):
                if STEPS['colocar-banco'](Path(source), Path(target)):
                    someone_lists()
                return real(source, target)

            monkeypatch.setattr(os, 'replace', list_then_replace)
        answer = restore(client, headers, backup)
        monkeypatch.undo()
        assert seen == [moment]
        assert answer.status_code == 200, answer.text
        assert library(tmp_path)['jogos'] == ['Alan Wake 2'] and library(tmp_path)['imagens']
        assert leftovers(tmp_path) == []


def test_the_safety_backup_is_enough_to_bring_back_the_state_from_before_the_restore(tmp_path):
    with open_client(tmp_path) as client:
        headers, backup = prepare(client)
        before = library(tmp_path)
        safety = restore(client, headers, backup).json()['backup_seguranca']
        assert library(tmp_path) != before
        headers = {'Authorization': 'Bearer ' + client.post('/api/sessao', json={'perfil_id': 1, 'senha': 'senha-teste-123'}).json()['token']}
        assert restore(client, headers, safety).status_code == 200
        assert library(tmp_path) == before


def test_the_installed_app_does_not_import_an_old_library_over_an_interrupted_restore(tmp_path):
    source, target = tmp_path / 'portatil', tmp_path / 'instalado'
    Database(source).initialize()
    target.mkdir()
    (target / JOURNAL).write_text(json.dumps({'carimbo': '20260101-000000', 'tinha_banco': True, 'tinha_imagens': True}), encoding='utf-8')
    assert import_previous_data(target, source) is False
    assert not (target / 'nexus.sqlite3').exists()
