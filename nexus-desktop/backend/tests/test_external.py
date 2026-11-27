"""Acesso de fora de casa por conexão direta ao endereço Tailscale deste computador.

Endereços e nomes abaixo são fictícios. Nenhum teste consulta o Tailscale real da máquina (ver conftest.py).
"""
import http.client
import io
import json
import re
import socket
import ssl
import subprocess

import pytest
from fastapi.testclient import TestClient
from PIL import Image
from nexus_backend import accounts, network
from nexus_backend.api import create_app

from tests.accounts_helper import new_account
from tests.test_network import free_port, loopback_only

REAL_TAILSCALE_CLI = getattr(network, 'tailscale_cli', None)  # guardado antes de o conftest substituir
PASSWORD = 'senha-teste-123'
PC = ('127.0.0.1', 5000)
PC_TAILSCALE = '100.101.102.103'
PHONE = ('100.101.102.104', 5000)  # celular em dados móveis: chega com o endereço dele na rede Tailscale
TAILSCALE_NAME = 'pc-exemplo.rede-exemplo.ts.net'
TAILSCALE = {'enderecos': [PC_TAILSCALE], 'nomes': [TAILSCALE_NAME]}
NOTHING = {'enderecos': [], 'nomes': []}
LOCAL_ONLY_PREFIXES = ('/api/admin', '/api/manutencao', '/api/atualizacao')


def tailscale_status(**changes):
    status = {'BackendState': 'Running', 'CurrentTailnet': {'MagicDNSEnabled': True},
              'Self': {'DNSName': 'PC-Exemplo.rede-exemplo.ts.net.', 'TailscaleIPs': [PC_TAILSCALE, 'fd7a:115c:a1e0::1']},
              'Peer': {'x': {'DNSName': 'outro.rede-exemplo.ts.net.', 'TailscaleIPs': ['100.99.99.99'], 'HostName': 'João'}}}
    status.update(changes)
    return status


def runner(output, returncode=0, calls=None):
    def run(command, **options):
        if calls is not None:
            calls.append((command, options))
        if isinstance(output, Exception):
            raise output
        text = output if isinstance(output, str) else json.dumps(output, ensure_ascii=False)
        return subprocess.CompletedProcess(command, returncode, stdout=text, stderr='')
    return run


def fake_cli(tmp_path):
    cli = tmp_path / 'tailscale.exe'
    cli.write_bytes(b'')
    return cli


def test_tailscale_identity_is_read_without_changing_anything(tmp_path):
    cli = fake_cli(tmp_path)
    calls = []
    assert network.tailscale_identity(cli=cli, run=runner(tailscale_status(), calls=calls)) == TAILSCALE, 'only this computer, IPv4, name without dot'
    (command, options), = calls
    assert command == [str(cli), 'status', '--json'], 'a read-only query is the only command Nexus may send to Tailscale'
    assert options['timeout'] <= 10 and options['stdin'] == subprocess.DEVNULL and not options.get('shell')


@pytest.mark.parametrize('output, returncode', [
    (tailscale_status(BackendState='Stopped'), 0), (tailscale_status(BackendState='NeedsLogin'), 0), (tailscale_status(Self=None), 0),
    (tailscale_status(), 1), ('não é json', 0), ('[1, 2]', 0), (subprocess.TimeoutExpired('tailscale', 5), 0), (PermissionError('negado'), 0)])
def test_tailscale_identity_is_empty_when_tailscale_is_unavailable(tmp_path, output, returncode):
    assert network.tailscale_identity(cli=fake_cli(tmp_path), run=runner(output, returncode)) == NOTHING


def test_tailscale_identity_ignores_foreign_addresses_and_names(tmp_path):
    cli = fake_cli(tmp_path)
    odd = tailscale_status(Self={'DNSName': 'nome inválido', 'TailscaleIPs': ['8.8.8.8', '127.0.0.1', '192.168.0.2', 'x', None, PC_TAILSCALE]})
    assert network.tailscale_identity(cli=cli, run=runner(odd)) == {'enderecos': [PC_TAILSCALE], 'nomes': []}
    no_dns = tailscale_status(CurrentTailnet={'MagicDNSEnabled': False})
    assert network.tailscale_identity(cli=cli, run=runner(no_dns)) == {'enderecos': [PC_TAILSCALE], 'nomes': []}, 'a name the phone cannot resolve is not announced'
    assert network.tailscale_identity(cli=tmp_path / 'ausente.exe', run=runner(AssertionError('não deveria executar'))) == NOTHING


def test_the_tailscale_program_is_only_taken_from_program_files(tmp_path, monkeypatch):
    assert REAL_TAILSCALE_CLI is not None
    monkeypatch.setenv('ProgramFiles', str(tmp_path))
    monkeypatch.setenv('PATH', str(tmp_path / 'qualquer-pasta'))
    assert REAL_TAILSCALE_CLI() == tmp_path / 'Tailscale' / 'tailscale.exe', 'never resolved through PATH'


def listener(app, lan=('192.168.50.7',), tailscale=TAILSCALE):
    access = loopback_only(app, list(lan))
    access.tailscale_source = lambda: {key: list(values) for key, values in tailscale.items()}
    return access


def administrator(local):
    created = local.post('/api/perfis', json={'nome': 'Admin Teste', 'senha': PASSWORD})
    assert created.status_code == 201, created.text
    session = local.post('/api/sessao', json={'perfil_id': created.json()['id'], 'senha': PASSWORD}).json()
    return {'Authorization': 'Bearer ' + session['token']}, created.json()['id']


def give_photo(local, headers, admin_id):
    """Sem foto, a rota responderia 404 de qualquer jeito e a recusa de fora não provaria nada."""
    picture = io.BytesIO()
    Image.new('RGB', (300, 300), '#a63ab7').save(picture, 'PNG')
    stored = local.post('/api/imagens?tipo=avatar&x=0&y=0&largura=300&altura=300', headers=headers, content=picture.getvalue())
    assert stored.status_code == 201, stored.text
    assert local.put('/api/conta/avatar', headers=headers, json={'imagem_id': stored.json()['id']}).status_code == 200
    assert local.get(f'/api/perfis/{admin_id}/avatar').status_code == 200


def enable(local, port):
    headers, admin_id = administrator(local)
    enabled = local.put('/api/acesso-rede', headers=headers, json={'ativo': True, 'porta': port})
    assert enabled.status_code == 200, enabled.text
    return headers, admin_id, enabled.json()


def test_certificate_hosts_and_addresses_cover_tailscale(tmp_path):
    from cryptography import x509
    app = create_app(tmp_path)
    access = listener(app)
    port = free_port()
    try:
        with TestClient(app, client=PC) as local:
            _, _, status = enable(local, port)
        assert status['enderecos'] == [f'https://192.168.50.7:{port}', f'https://meu-pc:{port}'], 'home Wi-Fi addresses'
        assert status['enderecos_fora'] == [f'https://{PC_TAILSCALE}:{port}', f'https://{TAILSCALE_NAME}:{port}']
        assert status['tailscale'] == {'detectado': True, 'incluido': True}
        leaf = x509.load_pem_x509_certificate(access.certificates.server_cert.read_bytes())
        san = leaf.extensions.get_extension_for_class(x509.SubjectAlternativeName).value
        assert {str(ip) for ip in san.get_values_for_type(x509.IPAddress)} == {'192.168.50.7', PC_TAILSCALE}
        assert san.get_values_for_type(x509.DNSName) == ['meu-pc', TAILSCALE_NAME]
        for host in (PC_TAILSCALE, TAILSCALE_NAME):
            with TestClient(app, base_url=f'https://{host}:{port}', client=PHONE) as phone:
                assert phone.get('/api/saude').status_code == 200, host
                attempt = phone.post('/api/sessao', json={'identificador': 'x', 'senha': PASSWORD}, headers={'Origin': f'https://{host}:{port}'})
                assert attempt.status_code == 401, 'the page served on this address is an accepted origin'
        with TestClient(app, base_url=f'https://100.101.102.200:{port}', client=PHONE) as stranger:
            assert stranger.get('/api/saude').status_code == 400, 'only the address of this computer, never the whole Tailscale range'
        access.stop()
        with TestClient(app, base_url=f'https://{PC_TAILSCALE}:{port}', client=PHONE) as phone:
            assert phone.get('/api/saude').status_code == 400
    finally:
        access.stop()


def test_tailscale_alone_is_enough_to_start(tmp_path):
    app = create_app(tmp_path)
    access = listener(app, lan=())
    port = free_port()
    try:
        with TestClient(app, client=PC) as local:
            _, _, status = enable(local, port)
            assert status['executando'] and status['enderecos'] == [f'https://meu-pc:{port}']
            assert status['enderecos_fora'][0] == f'https://{PC_TAILSCALE}:{port}'
    finally:
        access.stop()


def test_tailscale_connected_after_the_access_was_on_is_reported(tmp_path):
    app = create_app(tmp_path)
    access = listener(app, tailscale=NOTHING)
    port = free_port()
    try:
        with TestClient(app, client=PC) as local:
            headers, _, without = enable(local, port)
            assert without['enderecos_fora'] == [] and without['tailscale'] == {'detectado': False, 'incluido': False}

            access.tailscale_source = lambda: dict(TAILSCALE)  # o Tailscale conectou depois
            late = local.get('/api/acesso-rede', headers=headers).json()
            assert late['tailscale'] == {'detectado': True, 'incluido': False} and late['enderecos_fora'] == []

            local.put('/api/acesso-rede', headers=headers, json={'ativo': False})
            again = local.put('/api/acesso-rede', headers=headers, json={'ativo': True, 'porta': port}).json()
            assert again['tailscale'] == {'detectado': True, 'incluido': True} and len(again['enderecos_fora']) == 2
    finally:
        access.stop()


def test_the_listener_serves_a_valid_certificate_for_tailscale_and_ignores_proxy_headers(tmp_path):
    app = create_app(tmp_path)
    access = listener(app)
    port = free_port()
    try:
        with TestClient(app, client=PC) as local:
            enable(local, port)
            assert access.server.config.proxy_headers is False, 'a header must never rewrite the source address'
            trusted = ssl.create_default_context(cadata=access.certificates.ca_cert.read_text(encoding='ascii'))
            for name in (PC_TAILSCALE, TAILSCALE_NAME):
                with socket.create_connection(('127.0.0.1', port), timeout=5) as raw, trusted.wrap_socket(raw, server_hostname=name) as secured:
                    # Um repasse de TCP chega do próprio computador, mas com o endereço de fora no cabeçalho Host.
                    secured.sendall(f'GET /api/perfis HTTP/1.1\r\nHost: {name}:{port}\r\nConnection: close\r\n\r\n'.encode())
                    response = http.client.HTTPResponse(secured)
                    response.begin()
                    assert response.status == 200 and json.loads(response.read()) == [], name
    finally:
        access.stop()


def local_only_routes(app):
    """Toda rota de administração, manutenção e atualização, inclusive as que ainda vierem a ser criadas."""
    found = []
    for path, operations in app.openapi()['paths'].items():
        if path.startswith(LOCAL_ONLY_PREFIXES):
            concrete = re.sub(r'\{nome\}', 'nexus-backup-20260101-000000.zip', re.sub(r'\{(target|profile_id)\}', '1', path))
            found += [(method.upper(), concrete) for method in operations]
    return sorted(found)


def assert_treated_as_outside(client, headers, admin_id):
    """Mesmo com a senha e a sessão do administrador, nada do que é só deste computador fica disponível."""
    assert client.get('/api/perfis').json() == [], 'no list of profiles'
    assert client.get(f'/api/perfis/{admin_id}/avatar').status_code == 404
    reset = client.put(f'/api/perfis/{admin_id}/redefinir-senha', json={'nova_senha': 'outra-senha-456', 'confirmar_senha': 'outra-senha-456'})
    assert reset.status_code == 403, reset.text
    routes = local_only_routes(client.app)
    assert len(routes) >= 15 and ('POST', '/api/manutencao/backups') in routes and ('GET', '/api/admin/usuarios') in routes, routes
    for method, path in routes:
        refused = client.request(method, path, headers=headers)
        assert refused.status_code == 403, f'{method} {path} -> {refused.status_code} {refused.text}'
    assert client.put('/api/acesso-rede', headers=headers, json={'ativo': False}).status_code == 403
    assert client.put('/api/trofeus/fontes/steam', headers=headers, json={'api_key': 'A' * 32, 'identificacao': '76561198000000000'}).status_code == 403
    assert client.delete('/api/trofeus/fontes/steam', headers=headers).status_code == 403
    assert client.get('/api/acesso-rede', headers=headers).json()['local'] is False
    assert client.get('/api/trofeus/fontes', headers=headers).json()['local'] is False


def test_requests_from_tailscale_are_always_outside_even_for_the_administrator(tmp_path):
    app = create_app(tmp_path)
    access = listener(app)
    port = free_port()
    try:
        with TestClient(app, client=PC) as local:
            local_headers, admin_id, _ = enable(local, port)
            give_photo(local, local_headers, admin_id)
            for host in (PC_TAILSCALE, TAILSCALE_NAME, '127.0.0.1'):  # o último é um cabeçalho Host forjado
                with TestClient(app, base_url=f'https://{host}:{port}', client=PHONE) as phone:
                    session = phone.post('/api/sessao', json={'identificador': 'Admin Teste', 'senha': PASSWORD})
                    assert session.status_code == 200, 'the person can still use their library from outside'
                    headers = {'Authorization': 'Bearer ' + session.json()['token']}
                    assert phone.get('/api/jogos', headers=headers).status_code == 200
                    assert_treated_as_outside(phone, headers, admin_id)
            with TestClient(app, base_url=f'https://{PC_TAILSCALE}:{port}', client=(PC_TAILSCALE, 5000)) as through_tailscale:
                assert through_tailscale.get('/api/perfis').json() == [], 'even this computer counts as outside through its Tailscale address'
            assert local.get('/api/perfis').json() != [], 'the local window keeps working'
    finally:
        access.stop()


def test_from_tailscale_the_first_profile_is_refused_and_later_ones_wait_for_approval(tmp_path):
    app = create_app(tmp_path)
    with TestClient(app, client=PC) as local, TestClient(app, client=PHONE) as phone:
        assert phone.post('/api/perfis', json=new_account('Invasor')).status_code == 403
        administrator(local)
        created = phone.post('/api/perfis', json=new_account('Visitante'))
        assert created.status_code == 201 and created.json()['situacao'] == 'pendente'


@pytest.mark.parametrize('forwarded', [
    {'X-Forwarded-For': '127.0.0.1'}, {'X-Forwarded-Host': '127.0.0.1'}, {'X-Forwarded-Proto': 'https'}, {'Forwarded': 'for=127.0.0.1'},
    {'X-Real-IP': '127.0.0.1'}, {'Tailscale-User-Login': 'alguem@exemplo.com'}, {'Tailscale-Funnel-Request': '?1'}, {'X-Forwarded-For': ''}])
def test_a_proxy_on_this_computer_does_not_make_visitors_local(tmp_path, forwarded):
    """Tailscale Serve/Funnel e proxies reversos chegam por 127.0.0.1; não devem ser usados e, mesmo assim, não ganham acesso local."""
    app = create_app(tmp_path)
    with TestClient(app, client=PC) as local:
        headers, admin_id = administrator(local)
        assert local.get('/api/admin/usuarios', headers=headers).status_code == 200
        give_photo(local, headers, admin_id)
        with TestClient(app, base_url='http://127.0.0.1:48765', client=PC, headers=forwarded) as proxied:
            assert_treated_as_outside(proxied, headers, admin_id)


def test_who_is_this_computer():
    for host_header in (None, '127.0.0.1', '127.0.0.1:48765', 'localhost:8765', '[::1]:8443', 'LocalHost'):
        headers = {} if host_header is None else {'host': host_header}
        assert not accounts.is_remote('127.0.0.1', headers), host_header
    for source in (PHONE[0], PC_TAILSCALE, '192.168.0.9', 'fd7a:115c:a1e0::1', '', None, 'testclient', '127.0.0.1.evil'):
        assert accounts.is_remote(source, {'host': '127.0.0.1'}), f'source {source!r} is not proven to be this computer'
    for host_header in (PC_TAILSCALE, f'{PC_TAILSCALE}:8443', f'{TAILSCALE_NAME}:443', 'meu-pc:8443', ''):
        assert accounts.is_remote('127.0.0.1', {'host': host_header}), host_header
