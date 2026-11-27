"""Cadastro com aprovação, administrador, permissões por perfil, entrada por e-mail e código de recuperação."""
import sqlite3
from fastapi.testclient import TestClient
from nexus_backend import accounts
from nexus_backend.api import create_app
from nexus_backend.database import MIGRATIONS, SCHEMA, SCHEMA_VERSION, Database
from tests.accounts_helper import new_account

PASSWORD = 'senha-teste-123'
PC = ('127.0.0.1', 5000)
PHONE = ('192.168.15.50', 5000)


def enter(client, **who):
    return client.post('/api/sessao', json={'senha': PASSWORD, **who})


def bearer(response):
    assert response.status_code == 200, response.text
    return {'Authorization': 'Bearer ' + response.json()['token']}


def setup(app, local):
    admin = local.post('/api/perfis', json={'nome': 'Kiba Clayton', 'senha': PASSWORD})
    assert admin.status_code == 201 and admin.json()['situacao'] == 'ativo', admin.text
    return bearer(enter(local, perfil_id=admin.json()['id'])), admin.json()['id']


def test_password_and_email_rules():
    assert accounts.password_problem('curta1', 'Ana') and accounts.password_problem('somenteletras', 'Ana') and accounts.password_problem('1234567890', 'Ana')
    assert accounts.password_problem('aaaaaaaaa1a', 'Ana') and accounts.password_problem('kibajuan2026', 'KibaJuan') and accounts.password_problem('mariasilva99x', 'M', 'mariasilva@x.com')
    assert accounts.password_problem('lobo-azul-472', 'Ana', 'ana@x.com') == ''
    assert accounts.clean_email('  Nome@Exemplo.COM ') == 'nome@exemplo.com'
    for bad in ('', 'sem-arroba', 'a@b', 'a@@b.com', 'a..b@x.com', 'a b@x.com', 'a@-x.com'):
        try:
            accounts.clean_email(bad)
            raise AssertionError(bad)
        except ValueError:
            pass
    assert accounts.is_remote('192.168.0.9') and not accounts.is_remote('127.0.0.1') and not accounts.is_remote('::1')


def test_registration_waits_for_approval_and_the_admin_decides(tmp_path):
    app = create_app(tmp_path)
    with TestClient(app, client=PC) as local, TestClient(app, client=PHONE) as phone:
        assert phone.post('/api/perfis', json={'nome': 'Invasor', 'senha': PASSWORD}).status_code == 403, 'the first profile is created only on this computer'
        admin, admin_id = setup(app, local)
        assert phone.post('/api/perfis', json={'nome': 'Juan', 'senha': PASSWORD}).status_code == 422, 'e-mail is required'
        assert phone.post('/api/perfis', json={'nome': 'Juan', 'senha': 'fraca123', 'email': 'juan@exemplo.com'}).status_code == 422
        created = phone.post('/api/perfis', json={'nome': 'Juan', 'senha': PASSWORD, 'email': 'Juan@Exemplo.com'})
        assert created.status_code == 201 and created.json()['situacao'] == 'pendente', created.text
        juan = created.json()['id']
        assert phone.post('/api/perfis', json={'nome': 'Outro', 'senha': PASSWORD, 'email': 'juan@exemplo.com'}).status_code == 409
        assert phone.get('/api/perfis').json() == [] and phone.get(f'/api/perfis/{admin_id}/avatar').status_code == 404, 'the network never lists people'
        assert [p['nome'] for p in local.get('/api/perfis').json()] == ['Kiba Clayton'], 'pending accounts are not offered'
        waiting = enter(phone, identificador='juan@exemplo.com')
        assert waiting.status_code == 403 and 'aprovação' in waiting.json()['detail']
        wrong = phone.post('/api/sessao', json={'identificador': 'juan@exemplo.com', 'senha': 'errada-123456'})
        ghost = phone.post('/api/sessao', json={'identificador': 'ninguem@exemplo.com', 'senha': PASSWORD})
        assert wrong.status_code == ghost.status_code == 401 and wrong.json() == ghost.json(), 'unknown and wrong look the same'
        assert phone.post('/api/sessao', json={'senha': PASSWORD}).status_code == 422

        listed = local.get('/api/admin/usuarios', headers=admin).json()
        assert [u['situacao'] for u in listed['itens']] == ['pendente', 'ativo'] and 'senha_hash' not in listed['itens'][0] and listed['tem_codigo'] is False
        assert phone.get('/api/admin/usuarios', headers=admin).status_code == 403, 'administration only on this computer'
        approved = local.patch(f'/api/admin/usuarios/{juan}', headers=admin, json={'situacao': 'ativo'})
        assert approved.status_code == 200 and approved.json()['situacao'] == 'ativo'
        mine = bearer(enter(phone, identificador='  JUAN '))
        assert local.get('/api/admin/usuarios', headers=mine).status_code == 403
        assert local.patch(f'/api/admin/usuarios/{admin_id}', headers=mine, json={'situacao': 'bloqueado'}).status_code == 403
        assert local.patch(f'/api/admin/usuarios/{admin_id}', headers=admin, json={'situacao': 'bloqueado'}).status_code == 409, 'the admin cannot lock themselves out'
        assert local.delete(f'/api/admin/usuarios/{juan}', headers=admin).status_code == 409, 'used accounts are blocked, not deleted'

        assert local.patch(f'/api/admin/usuarios/{juan}', headers=admin, json={'situacao': 'bloqueado'}).status_code == 200
        assert phone.get('/api/resumo', headers=mine).status_code == 401, 'blocking ends the session at once'
        blocked = enter(phone, identificador='juan@exemplo.com')
        assert blocked.status_code == 403 and 'bloqueado' in blocked.json()['detail']

        assert phone.post('/api/perfis', json=new_account('Sexto')).status_code == 429, 'the sixth sign-up from the same address within the hour is refused'
        refused = local.post('/api/perfis', json=new_account('Recusado')).json()['id']
        assert local.delete(f'/api/admin/usuarios/{refused}', headers=admin).status_code == 204
        assert refused not in [u['id'] for u in local.get('/api/admin/usuarios', headers=admin).json()['itens']]


def test_permissions_are_enforced_by_the_service(tmp_path):
    app = create_app(tmp_path)
    with TestClient(app, client=PC) as local:
        admin, _ = setup(app, local)
        juan = local.post('/api/perfis', json=new_account('Juan')).json()['id']
        local.patch(f'/api/admin/usuarios/{juan}', headers=admin, json={'situacao': 'ativo'})
        mine = bearer(enter(local, perfil_id=juan))
        access = local.get('/api/resumo', headers=mine).json()['acesso']
        assert access == {'papel': 'usuario', 'permissoes': {'trofeus': True, 'importar': True, 'aparencia': True, 'celular': False, 'dados': False}}
        assert local.get('/api/trofeus/resumo', headers=mine).status_code == 200
        for method, path in (('get', '/api/manutencao/backups'), ('post', '/api/manutencao/backups'), ('get', '/api/atualizacao'), ('put', '/api/acesso-rede')):
            response = getattr(local, method)(path, headers=mine, **({'json': {'ativo': True}} if method == 'put' else {}))
            assert response.status_code == 403, (method, path, response.status_code)
        assert local.get('/api/manutencao/backups', headers=admin).status_code == 200

        changed = local.patch(f'/api/admin/usuarios/{juan}', headers=admin, json={'permissoes': {'trofeus': False, 'importar': False, 'aparencia': False}})
        assert changed.json()['permissoes']['trofeus'] is False
        assert local.get('/api/trofeus/resumo', headers=mine).status_code == 403, 'applies to the open session too'
        assert local.get('/api/trofeus/fontes', headers=mine).status_code == 403
        assert local.post('/api/trofeus/sincronizar', headers=mine, json={}).status_code == 403
        assert local.post('/api/capas/completar', headers=mine).status_code == 403
        assert local.put('/api/conta/preferencias', headers=mine, json={'tema': 'claro'}).status_code == 403
        assert local.get('/api/conta/preferencias', headers=mine).status_code == 200 and local.get('/api/jogos', headers=mine).status_code == 200
        partial = local.patch(f'/api/admin/usuarios/{juan}', headers=admin, json={'permissoes': {'trofeus': True}}).json()['permissoes']
        assert partial['trofeus'] is True and partial['importar'] is False, 'one switch does not reset the others'
        assert local.patch(f'/api/admin/usuarios/{juan}', headers=admin, json={'permissoes': {'dados': True}}).status_code == 422, 'backup is never granted'


def test_admin_password_reset_needs_the_recovery_code_once_it_exists(tmp_path):
    app = create_app(tmp_path)
    with TestClient(app, client=PC) as local:
        admin, admin_id = setup(app, local)
        new = {'nova_senha': 'outra-senha-456', 'confirmar_senha': 'outra-senha-456'}
        assert local.post('/api/admin/codigo-recuperacao', headers=admin, json={'senha_atual': 'errada'}).status_code == 401
        code = local.post('/api/admin/codigo-recuperacao', headers=admin, json={'senha_atual': PASSWORD}).json()['codigo']
        assert len(code) == 19 and local.get('/api/admin/usuarios', headers=admin).json()['tem_codigo'] is True
        assert local.put(f'/api/perfis/{admin_id}/redefinir-senha', json=new).status_code == 403
        assert local.put(f'/api/perfis/{admin_id}/redefinir-senha', json={**new, 'codigo': 'AAAA-AAAA-AAAA-AAAA'}).status_code == 403
        assert local.put(f'/api/perfis/{admin_id}/redefinir-senha', json={**new, 'codigo': code.lower()}).status_code == 204
        assert local.post('/api/sessao', json={'perfil_id': admin_id, 'senha': 'outra-senha-456'}).status_code == 200
        juan = local.post('/api/perfis', json=new_account('Juan')).json()['id']
        fresh = bearer(local.post('/api/sessao', json={'perfil_id': admin_id, 'senha': 'outra-senha-456'}))
        local.patch(f'/api/admin/usuarios/{juan}', headers=fresh, json={'situacao': 'ativo'})
        assert local.put(f'/api/admin/usuarios/{juan}/senha', headers=fresh, json={'nova_senha': 'fraca', 'confirmar_senha': 'fraca'}).status_code == 422
        assert local.put(f'/api/admin/usuarios/{juan}/senha', headers=fresh, json=new).status_code == 204
        assert local.post('/api/sessao', json={'perfil_id': juan, 'senha': 'outra-senha-456'}).status_code == 200


def test_migration_to_schema_8_makes_the_oldest_profile_the_administrator(tmp_path):
    db = Database(tmp_path)
    conn = sqlite3.connect(db.path)
    conn.executescript('BEGIN;' + SCHEMA + 'COMMIT;')
    for target in range(2, 8):
        conn.executescript('BEGIN;' + MIGRATIONS[target] + 'COMMIT;')
    conn.execute("INSERT INTO usuarios(id,nome,nome_chave,senha_hash) VALUES(1,'Kiba Clayton','kiba clayton','x')")
    conn.execute("INSERT INTO usuarios(id,nome,nome_chave,senha_hash) VALUES(2,'Kiba Juan','kiba juan','x')")
    conn.execute("INSERT INTO jogos(usuario_id,nome,nome_chave,plataforma,posicao) VALUES(2,'Control','control','PC',1)")
    conn.commit(); conn.close()
    db.initialize()
    with db.connection() as conn:
        assert conn.execute('PRAGMA user_version').fetchone()[0] == SCHEMA_VERSION == 8
        rows = [(r['nome'], r['papel'], r['situacao'], r['email']) for r in conn.execute('SELECT * FROM usuarios ORDER BY id')]
        assert rows == [('Kiba Clayton', 'admin', 'ativo', ''), ('Kiba Juan', 'usuario', 'ativo', '')]
        assert conn.execute('SELECT count(*) FROM jogos').fetchone()[0] == 1
