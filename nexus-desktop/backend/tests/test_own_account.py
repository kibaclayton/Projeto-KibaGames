"""Cada pessoa, inclusive o administrador, muda o próprio nome de entrada e e-mail confirmando a senha atual."""
from fastapi.testclient import TestClient

from nexus_backend.api import create_app
from tests.accounts_helper import approve, new_account

PASSWORD = 'senha-teste-123'
PC = ('127.0.0.1', 5000)
PHONE = ('192.168.15.50', 5000)


def enter(client, identifier, password=PASSWORD):
    return client.post('/api/sessao', json={'identificador': identifier, 'senha': password})


def bearer(response):
    assert response.status_code == 200, response.text
    return {'Authorization': 'Bearer ' + response.json()['token']}


def change(client, headers, nome, email, password=PASSWORD):
    return client.put('/api/conta/entrada', headers=headers, json={'senha_atual': password, 'nome': nome, 'email': email})


def make_admin(local, name='Kiba Clayton'):
    created = local.post('/api/perfis', json={'nome': name, 'senha': PASSWORD})
    assert created.status_code == 201, created.text
    return bearer(local.post('/api/sessao', json={'perfil_id': created.json()['id'], 'senha': PASSWORD})), created.json()['id']


def test_the_administrator_sets_own_name_and_email_and_enters_from_the_phone_with_them(tmp_path):
    app = create_app(tmp_path)
    with TestClient(app, client=PC) as local, TestClient(app, client=PHONE) as phone:
        admin, admin_id = make_admin(local)
        assert local.get('/api/conta', headers=admin).json() == {'id': admin_id, 'nome': 'Kiba Clayton', 'avatar_id': None, 'email': ''}

        saved = change(local, admin, '  Kiba  ', '  Kiba@Exemplo.COM ')

        assert saved.status_code == 200, saved.text
        assert saved.json() == {'id': admin_id, 'nome': 'Kiba', 'avatar_id': None, 'email': 'kiba@exemplo.com'}
        assert local.get('/api/conta', headers=admin).json() == saved.json(), 'the open session stays valid'
        assert enter(phone, 'kiba').json()['perfil']['id'] == admin_id
        assert enter(phone, 'KIBA@exemplo.com').json()['perfil']['id'] == admin_id
        assert enter(phone, 'Kiba Clayton').status_code == 401, 'the old name no longer enters'
        assert local.get('/api/resumo', headers=admin).json()['acesso']['papel'] == 'admin'
        assert [p['nome'] for p in local.get('/api/perfis').json()] == ['Kiba']


def test_the_current_password_is_required_and_a_wrong_one_changes_nothing(tmp_path):
    app = create_app(tmp_path)
    with TestClient(app, client=PC) as local:
        admin, _ = make_admin(local)

        refused = change(local, admin, 'Outro Nome', 'outro@exemplo.com', password='errada-123456')

        # 403 e não 401: na interface, 401 significa sessão encerrada.
        assert refused.status_code == 403 and refused.json()['detail'] == 'Senha atual incorreta.'
        current = local.get('/api/conta', headers=admin).json()
        assert (current['nome'], current['email']) == ('Kiba Clayton', '')
        assert local.put('/api/conta/entrada', headers=admin, json={'nome': 'Outro', 'email': ''}).status_code == 422
        assert local.put('/api/conta/entrada', json={'senha_atual': PASSWORD, 'nome': 'Outro', 'email': ''}).status_code == 401


def test_repeated_wrong_passwords_are_limited(tmp_path):
    app = create_app(tmp_path)
    with TestClient(app, client=PC) as local:
        admin, _ = make_admin(local)
        answers = [change(local, admin, 'Outro', '', password='errada-123456').status_code for _ in range(8)]
        assert 429 in answers and set(answers) == {403, 429}, answers


def test_name_and_email_of_another_account_are_never_duplicated(tmp_path):
    app = create_app(tmp_path)
    with TestClient(app, client=PC) as local:
        admin, _ = make_admin(local)
        other = new_account('João Silva')
        assert local.post('/api/perfis', json=other).status_code == 201  # continua pendente: também conta

        same_name = change(local, admin, '  JOAO SILVA ', 'livre@exemplo.com')
        same_email = change(local, admin, 'Nome Livre', other['email'].upper())

        assert same_name.status_code == 409 and 'nome' in same_name.json()['detail']
        assert same_email.status_code == 409 and 'e-mail' in same_email.json()['detail']
        current = local.get('/api/conta', headers=admin).json()
        assert (current['nome'], current['email']) == ('Kiba Clayton', ''), 'a refusal saves neither field'
        assert change(local, admin, 'KIBA CLAYTON', '').status_code == 200, 'your own name in another case is fine'


def test_guessing_which_names_exist_is_limited_even_with_the_right_password(tmp_path):
    app = create_app(tmp_path)
    with TestClient(app, client=PC) as local:
        admin, _ = make_admin(local)
        assert local.post('/api/perfis', json=new_account('Juan')).status_code == 201
        answers = [change(local, admin, 'Juan', '').status_code for _ in range(8)]
        assert 429 in answers and set(answers) == {409, 429}, answers


def test_a_successful_change_does_not_count_against_the_limit(tmp_path):
    app = create_app(tmp_path)
    with TestClient(app, client=PC) as local:
        admin, _ = make_admin(local)
        answers = [change(local, admin, f'Kiba {number}', '').status_code for number in range(8)]
        assert answers == [200] * 8, answers


def test_invalid_values_are_refused(tmp_path):
    app = create_app(tmp_path)
    with TestClient(app, client=PC) as local:
        admin, _ = make_admin(local)
        assert change(local, admin, 'Kiba Clayton', 'sem-arroba').status_code == 422
        assert change(local, admin, '   ', '').status_code == 422
        assert change(local, admin, 'x' * 61, '').status_code == 422
        at_sign = change(local, admin, 'kiba@casa', '')
        assert at_sign.status_code == 422 and '@' in at_sign.json()['detail'], 'a name never looks like an e-mail'


def test_an_old_name_with_an_at_sign_can_be_kept_while_setting_the_email(tmp_path):
    app = create_app(tmp_path)
    with TestClient(app, client=PC) as local:
        admin, _ = make_admin(local, name='kiba@casa')
        saved = change(local, admin, 'kiba@casa', 'kiba@exemplo.com')
        assert saved.status_code == 200 and saved.json()['email'] == 'kiba@exemplo.com', saved.text


def test_a_regular_person_changes_only_own_data_even_from_outside_and_can_remove_the_email(tmp_path):
    app = create_app(tmp_path)
    with TestClient(app, client=PC) as local, TestClient(app, client=PHONE) as phone:
        _, admin_id = make_admin(local)
        person = new_account('Juan')
        juan = local.post('/api/perfis', json=person).json()['id']
        approve(local)
        mine = bearer(enter(phone, person['email']))
        with app.state.db.connection() as conn:
            conn.execute('UPDATE usuarios SET permissoes=? WHERE id=?', ('{"trofeus": false, "importar": false, "aparencia": false}', juan))

        saved = change(phone, mine, 'Juanzinho', '')

        assert saved.status_code == 200 and saved.json() == {'id': juan, 'nome': 'Juanzinho', 'avatar_id': None, 'email': ''}, saved.text
        assert enter(phone, 'juanzinho').status_code == 200 and enter(phone, person['email']).status_code == 401
        with app.state.db.connection() as conn:
            assert tuple(conn.execute('SELECT nome,email,papel FROM usuarios WHERE id=?', (admin_id,)).fetchone()) == ('Kiba Clayton', '', 'admin')
