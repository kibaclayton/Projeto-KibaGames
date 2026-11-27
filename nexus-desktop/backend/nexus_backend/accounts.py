"""Contas: regras de cadastro, quem pode o quê e a lista que o administrador vê.

Há um administrador (o perfil principal). Os demais se cadastram com nome, e-mail e senha e ficam pendentes até a
aprovação. Por perfil, o administrador liga ou desliga Troféus, Importar e Aparência; Celular e Backup/atualização são
só dele, porque mexem no computador e nos dados de todos (um backup contém todas as bibliotecas e restaurar troca todas
as contas). As regras valem no serviço; esconder menus na interface é só o reflexo delas.
"""
import ipaddress
import json
import re

GRANTABLE = ('trofeus', 'importar', 'aparencia')
ADMIN_ONLY = ('celular', 'dados')
MAX_PENDING = 20
MIN_PASSWORD = 10
COMMON_PASSWORDS = {'1234567890', '0123456789', 'password123', 'senha12345', 'senha123456', 'qwerty12345', 'abc1234567', '123456789a', 'nexus12345', 'brasil12345'}
EMAIL = re.compile(r"[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+")


def clean_email(value: str) -> str:
    value = (value or '').strip().lower()
    if not value or len(value) > 120 or '..' in value or not EMAIL.fullmatch(value):
        raise ValueError('Informe um e-mail válido, como nome@exemplo.com.')
    return value


def password_problem(password: str, name: str, email: str = '') -> str:
    """Exigência para senha de cadastro novo; devolve o motivo da recusa ou texto vazio."""
    lowered = password.lower()
    if len(password) < MIN_PASSWORD:
        return f'Use uma senha com pelo menos {MIN_PASSWORD} caracteres.'
    if not re.search(r'[^\W\d_]', password) or not re.search(r'\d', password):
        return 'A senha precisa ter letras e números.'
    if lowered in COMMON_PASSWORDS or len(set(lowered)) < 5:
        return 'Essa senha é fácil demais de adivinhar.'
    for part in (name.strip().lower(), email.split('@')[0].lower()):
        if len(part) >= 4 and part in lowered:
            return 'A senha não pode conter o seu nome nem o seu e-mail.'
    return ''


def is_remote(host: str | None) -> bool:
    """Verdadeiro só para um endereço IP que não é o próprio computador."""
    try:
        return not ipaddress.ip_address(host or '').is_loopback
    except ValueError:
        return False


def permissions(row) -> dict[str, bool]:
    if row['papel'] == 'admin':
        return {key: True for key in GRANTABLE + ADMIN_ONLY}
    try:
        stored = json.loads(row['permissoes'] or '{}')
    except ValueError:
        stored = {}
    return {**{key: bool(stored.get(key, True)) for key in GRANTABLE}, **{key: False for key in ADMIN_ONLY}}


def required_permission(method: str, path: str) -> str | None:
    """Qual permissão uma rota autenticada exige. Um único lugar decide, para nenhuma rota ficar de fora por esquecimento."""
    if path.startswith('/api/manutencao') or path.startswith('/api/atualizacao'):
        return 'dados'
    if path.startswith('/api/acesso-rede') and method != 'GET':
        return 'celular'
    if path == '/api/conta/preferencias' and method != 'GET':
        return 'aparencia'
    if path == '/api/capas/completar':
        return 'importar'
    if path == '/api/trofeus/resumo' or path.startswith('/api/trofeus/jogo/'):
        return 'trofeus'
    if path.startswith('/api/trofeus'):
        return 'importar'
    return None


def listing(conn) -> list[dict]:
    rows = conn.execute('SELECT u.id,u.nome,u.email,u.avatar_id,u.papel,u.situacao,u.permissoes,u.criado, '
                        '(SELECT count(*) FROM jogos j WHERE j.usuario_id=u.id) jogos FROM usuarios u '
                        "ORDER BY (u.situacao='pendente') DESC, (u.papel='admin') DESC, u.nome_chave").fetchall()
    return [{**{key: row[key] for key in ('id', 'nome', 'email', 'avatar_id', 'papel', 'situacao', 'criado', 'jogos')}, 'permissoes': permissions(row)} for row in rows]
