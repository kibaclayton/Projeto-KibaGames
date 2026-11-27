"""Backup, restauração, integridade e limpeza de imagens órfãs.

Um backup é um ZIP com um instantâneo consistente de `nexus.sqlite3` (API de backup do SQLite, segura com o
aplicativo aberto), a pasta `images/` e um `manifesto.json` com versão, contagens e o SHA-256 de cada arquivo.
Certificados, chaves e a preferência de acesso pela rede ficam de fora: são deste computador, não da biblioteca.

A restauração só aceita arquivos da pasta `backups/` dentro da pasta de dados, valida hashes e integridade antes de
tocar em qualquer coisa, faz um backup de segurança do estado atual e troca os arquivos por renomeação.

A troca é tudo ou nada. Antes do primeiro movimento é gravado um registro (`.restauracao-em-andamento.json`); enquanto
ele existir, a biblioteca de antes está nos itens `.anterior-*` (ou ainda no lugar) e a limpeza não apaga nada. Uma
falha desfaz a troca na hora; se o programa fechar no meio, ou se desfazer também falhar, a próxima abertura desfaz
antes de abrir o banco. Concluída a troca, o registro é removido e os itens de antes viram `.descartar-*`, que a
limpeza apaga. A limpeza nunca apaga um `.anterior-*`.
"""
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import sqlite3
import threading
import time
import zipfile

from .database import SCHEMA_VERSION, Database

BACKUP_DIR = 'backups'
BACKUP_NAME = re.compile(r'^nexus-backup-\d{8}-\d{6}(-[a-z-]+)?\.zip$')
MAINTENANCE = threading.Lock()
JOURNAL = '.restauracao-em-andamento.json'
STAMP = re.compile(r'^\d{8}-\d{6}(-\d+)?$')


class RestoreError(RuntimeError):
    """A restauração não aconteceu; a mensagem diz à pessoa em que estado a biblioteca ficou."""


def _sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with open(path, 'rb') as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b''):
            digest.update(chunk)
    return digest.hexdigest()


def _stamp() -> str:
    # Hora local no nome do arquivo, para bater com o que a pessoa vê no relógio; o manifesto guarda o instante em UTC.
    return datetime.now().strftime('%Y%m%d-%H%M%S')


def backups_directory(db: Database) -> Path:
    return db.directory / BACKUP_DIR


def _remove_tree(path: Path, attempts: int = 5) -> bool:
    """No Windows um arquivo aberto (uma miniatura sendo servida) impede a remoção; tenta de novo com espera."""
    for attempt in range(attempts):
        shutil.rmtree(path, ignore_errors=True)
        if not path.exists():
            return True
        time.sleep(0.2 * (attempt + 1))
    return not path.exists()


def cleanup_leftovers(db: Database):
    """Apaga pastas de preparo e itens já substituídos por uma restauração concluída.

    Os `.anterior-*` ficam: podem ser a única cópia da biblioteca de antes. Com uma troca pendente, nada é apagado.
    """
    if (db.directory / JOURNAL).exists():
        return
    for leftover in list(db.directory.glob('.restaurando-*')) + list(db.directory.glob('.descartar-*')):
        if leftover.is_dir():
            _remove_tree(leftover, attempts=1)
        else:
            try:
                leftover.unlink()
            except OSError:
                pass


def _counts(conn) -> dict:
    return {table: conn.execute(f'SELECT count(*) FROM {table}').fetchone()[0] for table in ('usuarios', 'jogos', 'colecoes', 'imagens', 'avatares')}


def create_backup(db: Database, reason: str = 'manual') -> dict:
    """Instantâneo consistente do banco + imagens, com manifesto e hashes, escrito de forma atômica."""
    folder = backups_directory(db)
    folder.mkdir(parents=True, exist_ok=True)
    suffix = f'-{reason}' if reason and reason != 'manual' else ''
    name = f'nexus-backup-{_stamp()}{suffix}.zip'
    target = folder / name
    counter = 1
    while target.exists():
        counter += 1
        target = folder / f'nexus-backup-{_stamp()}{suffix}-{counter}.zip'
    snapshot = folder / f'.{target.stem}.sqlite3'
    temporary = folder / f'.{target.name}.tmp'
    try:
        source, copy = sqlite3.connect(db.path), sqlite3.connect(snapshot)
        try:
            source.backup(copy)
            version = copy.execute('PRAGMA user_version').fetchone()[0]
            counts = _counts(copy)
        finally:
            copy.close()
            source.close()
        files = {'nexus.sqlite3': _sha256(snapshot)}
        images_dir = db.directory / 'images'
        image_files = sorted(p for p in images_dir.glob('*.webp')) if images_dir.is_dir() else []
        for image in image_files:
            files[f'images/{image.name}'] = _sha256(image)
        manifest = {'formato': 'nexus-wolfs-backup', 'versao_formato': 1, 'aplicativo': '0.3.0', 'esquema': version, 'criado': datetime.now(timezone.utc).isoformat(timespec='seconds'),
                    'motivo': reason, 'contagens': counts, 'arquivos': files}
        with zipfile.ZipFile(temporary, 'w') as archive:
            archive.writestr('manifesto.json', json.dumps(manifest, ensure_ascii=False, indent=2))
            archive.write(snapshot, 'nexus.sqlite3', compress_type=zipfile.ZIP_DEFLATED)
            for image in image_files:
                archive.write(image, f'images/{image.name}', compress_type=zipfile.ZIP_STORED)
        os.replace(temporary, target)
    finally:
        snapshot.unlink(missing_ok=True)
        temporary.unlink(missing_ok=True)
    return describe_backup(target)


def describe_backup(path: Path) -> dict:
    info = {'nome': path.name, 'bytes': path.stat().st_size, 'modificado': datetime.fromtimestamp(path.stat().st_mtime, timezone.utc).isoformat(timespec='seconds'), 'valido': False, 'manifesto': None, 'erro': ''}
    try:
        with zipfile.ZipFile(path) as archive:
            manifest = json.loads(archive.read('manifesto.json'))
        if manifest.get('formato') != 'nexus-wolfs-backup':
            raise ValueError('Formato desconhecido.')
        info['manifesto'] = {k: manifest.get(k) for k in ('aplicativo', 'esquema', 'criado', 'motivo', 'contagens')}
        info['manifesto']['imagens_arquivos'] = sum(1 for k in manifest.get('arquivos', {}) if k.startswith('images/'))
        info['valido'] = True
    except (OSError, ValueError, KeyError, zipfile.BadZipFile) as exc:
        info['erro'] = f'Arquivo inválido: {exc}'
    return info


def list_backups(db: Database) -> list[dict]:
    # Listar não espera a trava; só limpa quando nenhuma manutenção está usando os arquivos temporários.
    if MAINTENANCE.acquire(blocking=False):
        try:
            cleanup_leftovers(db)
        finally:
            MAINTENANCE.release()
    folder = backups_directory(db)
    if not folder.is_dir():
        return []
    return [describe_backup(path) for path in sorted(folder.glob('nexus-backup-*.zip'), key=lambda p: p.name, reverse=True)]


def backup_path(db: Database, name: str) -> Path:
    if not BACKUP_NAME.match(name):
        raise ValueError('Nome de backup inválido.')
    path = backups_directory(db) / name
    if not path.is_file() or path.resolve().parent != backups_directory(db).resolve():
        raise FileNotFoundError('Backup não encontrado.')
    return path


def delete_backup(db: Database, name: str):
    backup_path(db, name).unlink()


def validate_backup(path: Path, destination: Path) -> dict:
    """Extrai para `destination` conferindo cada hash do manifesto e a integridade do banco; falha sem tocar na biblioteca."""
    with zipfile.ZipFile(path) as archive:
        manifest = json.loads(archive.read('manifesto.json'))
        if manifest.get('formato') != 'nexus-wolfs-backup' or 'nexus.sqlite3' not in manifest.get('arquivos', {}):
            raise ValueError('Este arquivo não é um backup do Nexus.')
        if int(manifest.get('esquema', 0)) > SCHEMA_VERSION:
            raise ValueError('Este backup foi feito por uma versão mais nova do Nexus.')
        names = set(archive.namelist())
        for member, expected in manifest['arquivos'].items():
            if member not in names or '..' in member or member.startswith('/'):
                raise ValueError(f'Arquivo ausente ou inválido no backup: {member}')
            out = destination / member
            out.parent.mkdir(parents=True, exist_ok=True)
            with archive.open(member) as source, open(out, 'wb') as target:
                shutil.copyfileobj(source, target)
            if _sha256(out) != expected:
                raise ValueError(f'O arquivo {member} está corrompido (hash diferente do manifesto).')
    conn = sqlite3.connect(destination / 'nexus.sqlite3')
    try:
        if conn.execute('PRAGMA integrity_check').fetchone()[0] != 'ok':
            raise ValueError('O banco dentro do backup falhou na verificação de integridade.')
        if conn.execute("SELECT count(*) FROM sqlite_master WHERE name='usuarios'").fetchone()[0] != 1:
            raise ValueError('O banco dentro do backup não tem as tabelas do Nexus.')
    finally:
        conn.close()
    return manifest


def _move(source: Path, target: Path, attempts: int = 5):
    """Renomeia. No Windows um arquivo aberto por um instante (miniatura sendo servida, antivírus) faz a renomeação
    ser recusada; tenta de novo com espera antes de desistir."""
    for attempt in range(attempts):
        try:
            os.replace(source, target)
            return
        except PermissionError:
            if attempt == attempts - 1:
                raise
            time.sleep(0.2 * (attempt + 1))


def _swap_paths(db: Database, stamp: str) -> tuple[Path, Path, Path]:
    return (db.directory / f'.restaurando-{stamp}', db.directory / f'.anterior-{stamp}.sqlite3',
            db.directory / f'.anterior-{stamp}-images')


def _free_stamp(db: Database) -> str:
    """Um carimbo que não reaproveita o nome de nada que já está no disco."""
    base = stamp = _stamp()
    counter = 1
    while any(path.exists() for path in _swap_paths(db, stamp)):
        counter += 1
        stamp = f'{base}-{counter}'
    return stamp


def _write_journal(db: Database, record: dict):
    temporary = db.directory / f'{JOURNAL}.tmp'
    with open(temporary, 'w', encoding='utf-8') as stream:
        json.dump(record, stream)
        stream.flush()
        os.fsync(stream.fileno())
    _move(temporary, db.directory / JOURNAL)


def _remove_sidecars(db: Database):
    for suffix in ('-wal', '-shm'):
        db.path.with_name(db.path.name + suffix).unlink(missing_ok=True)


def _flush_wal(db: Database):
    """Passa o diário (WAL) para o banco. Sem isso, renomear o banco e apagar o diário perderia gravações recentes."""
    conn = sqlite3.connect(db.path)
    try:
        busy = conn.execute('PRAGMA wal_checkpoint(TRUNCATE)').fetchone()[0]
    finally:
        conn.close()
    if busy:
        raise RestoreError('O banco está ocupado agora, então nada foi trocado. A biblioteca continua como estava. '
                           'Espere alguns segundos e tente restaurar de novo.')


def _undo_swap(db: Database, record: dict):
    """Devolve banco e imagens de antes. Pode ser repetida: o que não tem `.anterior-*` nunca saiu do lugar.

    O que a restauração colocou no lugar é movido para a pasta de preparo em vez de apagado na hora.
    """
    staging, previous_db, previous_images = _swap_paths(db, record['carimbo'])
    staging.mkdir(parents=True, exist_ok=True)

    def set_aside(path: Path):
        if path.exists():
            # Nome curto: o caminho não pode ficar mais longo que o da extração, por causa do limite de 260 do Windows.
            counter = 1
            while (staging / f'x{counter}').exists():
                counter += 1
            _move(path, staging / f'x{counter}')

    if previous_db.exists():
        set_aside(db.path)
        _remove_sidecars(db)
        _move(previous_db, db.path)
    elif record['tinha_banco'] and not db.path.exists():
        raise RestoreError(f'O banco de antes da restauração não foi encontrado em {db.directory}.')
    images_dir = db.directory / 'images'
    if previous_images.exists():
        set_aside(images_dir)
        _move(previous_images, images_dir)
    elif record['tinha_imagens'] and not images_dir.is_dir():
        raise RestoreError(f'As imagens de antes da restauração não foram encontradas em {db.directory}.')
    elif not record['tinha_imagens']:
        set_aside(images_dir)
    (db.directory / JOURNAL).unlink()
    _remove_tree(staging)


def recover_interrupted_restore(db: Database) -> bool:
    """Roda antes de abrir o banco: desfaz uma troca que ficou pela metade. Falhar aqui impede a abertura, para o
    aplicativo não criar uma biblioteca vazia por cima da que precisa ser devolvida."""
    journal = db.directory / JOURNAL
    if not journal.exists():
        return False
    try:
        record = json.loads(journal.read_text(encoding='utf-8'))
        if not STAMP.match(record['carimbo']):
            raise ValueError('carimbo inválido')
        _undo_swap(db, {'carimbo': record['carimbo'], 'tinha_banco': bool(record['tinha_banco']),
                        'tinha_imagens': bool(record['tinha_imagens'])})
    except (OSError, ValueError, KeyError, TypeError, RestoreError) as exc:
        raise RestoreError(f'Uma restauração ficou pela metade e não foi possível desfazê-la sozinho ({exc}). '
                           f'Nada foi apagado. Não mexa nos arquivos de {db.directory} antes de pedir ajuda.') from exc
    return True


def _set_apart_previous(db: Database, stamp: str, previous_db: Path, previous_images: Path):
    """Depois da troca concluída: marca os itens de antes como descartáveis. Se algo estiver em uso, fica no disco."""
    for path, name in ((previous_images, f'.descartar-{stamp}-images'), (previous_db, f'.descartar-{stamp}.sqlite3')):
        try:
            if path.exists():
                _move(path, db.directory / name)
        except OSError:
            pass


def restore_backup(db: Database, name: str) -> dict:
    """Valida, faz backup de segurança do estado atual e troca banco e imagens por renomeação, tudo ou nada."""
    path = backup_path(db, name)
    if (db.directory / JOURNAL).exists():
        raise RestoreError('Uma restauração anterior ficou pela metade. Feche e abra o Nexus de novo antes de continuar.')
    stamp = _free_stamp(db)
    staging, previous_db, previous_images = _swap_paths(db, stamp)
    try:
        staging.mkdir(parents=True, exist_ok=False)
        manifest = validate_backup(path, staging)
        safety = create_backup(db, 'antes-de-restaurar')
        images_dir = db.directory / 'images'
        try:
            _flush_wal(db)
            record = {'carimbo': stamp, 'backup': name, 'tinha_banco': db.path.exists(), 'tinha_imagens': images_dir.is_dir()}
            _write_journal(db, record)
        except (OSError, sqlite3.Error) as exc:
            raise RestoreError(f'Não foi possível começar a restauração ({exc}). A biblioteca continua como estava.') from exc
        try:
            if record['tinha_imagens']:
                _move(images_dir, previous_images)
            if record['tinha_banco']:
                _move(db.path, previous_db)
            _remove_sidecars(db)
            _move(staging / 'nexus.sqlite3', db.path)
            staged_images = staging / 'images'
            if staged_images.is_dir():
                _move(staged_images, images_dir)
            else:
                images_dir.mkdir(exist_ok=True)
            db.initialize()  # aplica migrações se o backup for de um esquema anterior
            (db.directory / JOURNAL).unlink()  # daqui em diante a biblioteca é a do backup
        except Exception as exc:
            try:
                _undo_swap(db, record)
            except (OSError, RestoreError) as undo:
                raise RestoreError(f'A restauração falhou ({exc}) e não foi possível desfazer agora ({undo}). Nada foi apagado. '
                                   'Antes de usar, feche e abra o Nexus de novo: ao abrir, ele devolve a biblioteca de antes. '
                                   f"O backup de segurança é {safety['nome']}.") from exc
            raise RestoreError(f'A restauração falhou ({exc}). A biblioteca continua como estava. Tente de novo.') from exc
        _set_apart_previous(db, stamp, previous_db, previous_images)
        cleanup_leftovers(db)
        return {'restaurado': name, 'backup_seguranca': safety['nome'], 'contagens': manifest.get('contagens')}
    finally:
        if not (db.directory / JOURNAL).exists():
            _remove_tree(staging)


def integrity(db: Database) -> dict:
    with db.connection() as conn:
        check = [row[0] for row in conn.execute('PRAGMA integrity_check')]
        foreign = [dict(zip(('tabela', 'linha', 'referencia', 'indice'), row)) for row in conn.execute('PRAGMA foreign_key_check')]
        counts = _counts(conn)
        version = conn.execute('PRAGMA user_version').fetchone()[0]
    return {'ok': check == ['ok'] and not foreign, 'integridade': check, 'chaves_estrangeiras': foreign, 'contagens': counts, 'esquema': version}


ORPHAN_SQL = """
SELECT id, bytes FROM imagens WHERE id NOT IN (SELECT capa_id FROM jogos WHERE capa_id IS NOT NULL)
 AND id NOT IN (SELECT avatar_id FROM usuarios WHERE avatar_id IS NOT NULL)
 AND id NOT IN (SELECT capa_id FROM colecoes WHERE capa_id IS NOT NULL)
 AND id NOT IN (SELECT imagem_id FROM avatares)
 AND id NOT IN (SELECT fundo_id FROM jogos WHERE fundo_id IS NOT NULL)
"""


def find_orphans(db: Database) -> dict:
    """Imagens sem uso: registros não referenciados por jogo, avatar ou coleção, e arquivos sem registro."""
    images_dir = db.directory / 'images'
    with db.connection() as conn:
        rows = [dict(r) for r in conn.execute(ORPHAN_SQL)]
        known = {r['id'] for r in conn.execute('SELECT id FROM imagens')}
    stray = []
    if images_dir.is_dir():
        for file in images_dir.glob('*.webp'):
            image_id = file.name.split('.')[0]
            if image_id not in known:
                stray.append({'arquivo': file.name, 'bytes': file.stat().st_size})
    bytes_on_disk = 0
    for row in rows:
        for suffix in ('', '.thumb'):
            file = images_dir / f"{row['id']}{suffix}.webp"
            if file.is_file():
                bytes_on_disk += file.stat().st_size
    return {'registros': len(rows), 'arquivos_sem_registro': len(stray), 'bytes': bytes_on_disk + sum(s['bytes'] for s in stray)}


def clean_orphans(db: Database) -> dict:
    safety = create_backup(db, 'antes-de-limpar')
    images_dir = db.directory / 'images'
    removed_rows = removed_files = freed = 0
    with db.connection() as conn:
        rows = [dict(r) for r in conn.execute(ORPHAN_SQL)]
        for row in rows:
            conn.execute('DELETE FROM imagens WHERE id=?', (row['id'],))
            removed_rows += 1
            for suffix in ('', '.thumb'):
                file = images_dir / f"{row['id']}{suffix}.webp"
                if file.is_file():
                    freed += file.stat().st_size
                    file.unlink()
                    removed_files += 1
        known = {r['id'] for r in conn.execute('SELECT id FROM imagens')}
    if images_dir.is_dir():
        for file in images_dir.glob('*.webp'):
            if file.name.split('.')[0] not in known:
                freed += file.stat().st_size
                file.unlink()
                removed_files += 1
    return {'registros_removidos': removed_rows, 'arquivos_removidos': removed_files, 'bytes_liberados': freed, 'backup_seguranca': safety['nome']}
