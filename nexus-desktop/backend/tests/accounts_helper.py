"""Apoio aos testes: a partir do segundo perfil o cadastro pede e-mail e nasce pendente."""
import hashlib


def new_account(name: str, password: str = 'senha-teste-123') -> dict:
    return {'nome': name, 'senha': password, 'email': hashlib.sha256(name.casefold().encode()).hexdigest()[:12] + '@exemplo.com'}


def approve(client) -> None:
    """Aprova todos os cadastros pendentes direto no banco do teste (a rota do administrador tem testes próprios)."""
    with client.app.state.db.connection() as conn:
        conn.execute("UPDATE usuarios SET situacao='ativo' WHERE situacao='pendente'")
