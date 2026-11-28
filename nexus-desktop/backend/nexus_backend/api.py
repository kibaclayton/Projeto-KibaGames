from contextlib import asynccontextmanager
from datetime import datetime, timezone
import http.client
import json
import logging
import secrets
from pathlib import Path
import sqlite3
import threading
from typing import Annotated, Literal
import zipfile

from fastapi import Depends, FastAPI, HTTPException, Query, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, RedirectResponse
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import ValidationError
from starlette.concurrency import run_in_threadpool

from .covers import DETAILS_CACHE_SECONDS, SEARCH_CACHE_SECONDS, SOURCES, Cache, Throttle, download_cover, fetch_preview, game_details, search_covers
from .database import Database, data_directory, normalize
from .images import MAX_BYTES, download_image, store_image
from . import accounts, avatars, guides, igdb, maintenance, rankings, steam_login, trophies, videos
from .models import (AdminConfirm, AdminUpdate, AvatarSlot, CandidateRef, CollectionInput, Crop, DeviceToken, EntryChange, GameInput, ImageRef, Login, NetworkInput, OrderInput, PasswordChange, PasswordReset,
                     PreferencesInput, ProfileCreate, PsnTotals, RemoteImage,SteamKeyInput, TrophyImportInput, TrophySource, TrophySourceInput, TrophySyncInput)
from .network import NetworkAccess
from .security import Sessions, check_password, device_login, encode_password, forget_device, forget_devices, list_devices, remember_device
from .service import SHELF_SQL, SHELVES, SUMMARY_COLUMNS, find_duplicate, game_result, owned, reorder_games, save_collection, save_game, validate_image

ORIGINS = ['http://127.0.0.1:1420', 'http://localhost:1420', 'http://127.0.0.1:4173',
           'http://localhost:4173', 'http://127.0.0.1:8765', 'http://localhost:8765',
           'http://tauri.localhost', 'https://tauri.localhost', 'tauri://localhost']
LOCAL_HOSTS = {'127.0.0.1', 'localhost', 'testserver'}


class LocalRequests:
    """Reject unknown hosts and foreign browser origins before mutations; bound body memory for all routes.

    Allowed hosts are the loopback names plus whatever the optional network listener announces while it runs.
    """
    def __init__(self, app, allowed_hosts=lambda: set()):
        self.app = app
        self.allowed_hosts = allowed_hosts

    async def __call__(self, scope, receive, send):
        if scope['type'] != 'http':
            return await self.app(scope, receive, send)
        headers = dict(scope['headers'])
        host = headers.get(b'host', b'').decode('latin1')
        hostname = host.rsplit(':', 1)[0] if ':' in host and not host.endswith(']') else host
        if hostname not in LOCAL_HOSTS and hostname not in self.allowed_hosts():
            return await JSONResponse({'detail': 'Host inválido.'}, status_code=400)(scope, receive, send)
        origin = headers.get(b'origin', b'').decode('latin1')
        own_origin = f"{scope.get('scheme', 'http')}://{host}"
        if origin and origin not in ORIGINS and origin != own_origin:
            return await JSONResponse({'detail': 'Origem não autorizada.'}, status_code=403)(scope, receive, send)
        limit = MAX_BYTES if scope['path'] == '/api/imagens' else 1024 * 1024
        chunks = bytearray()
        while True:
            message = await receive()
            if message['type'] == 'http.disconnect':
                return
            chunks.extend(message.get('body', b''))
            if len(chunks) > limit:
                return await JSONResponse({'detail': 'Conteúdo excede o limite.'}, status_code=413)(scope, receive, send)
            if not message.get('more_body'):
                break
        delivered = False

        async def replay():
            nonlocal delivered
            if not delivered:
                delivered = True
                return {'type': 'http.request', 'body': bytes(chunks), 'more_body': False}
            return await receive()

        async def safe_send(message):
            if message['type'] == 'http.response.start':
                message.setdefault('headers', []).extend([(b'x-content-type-options', b'nosniff'), (b'cache-control', b'no-store')])
            await send(message)
        await self.app(scope, replay, safe_send)


def create_app(directory: Path | None = None):
    db = Database(directory or data_directory())
    sessions = Sessions()

    @asynccontextmanager
    async def lifespan(app):
        maintenance.recover_interrupted_restore(db)  # antes de abrir o banco, para não criar um vazio por cima
        db.initialize()
        yield

    app = FastAPI(title="Nexus Wolf’s API local", version='0.3.0', lifespan=lifespan)
    network = NetworkAccess(app, db.directory)
    cover_throttle = Throttle()
    details_throttle = Throttle(limit=40, window=60)
    image_throttle = Throttle(limit=120, window=60)  # prévias e downloads por link: evita uso do serviço como proxy em massa
    search_cache, details_cache = Cache(SEARCH_CACHE_SECONDS), Cache(DETAILS_CACHE_SECONDS)
    device_throttle = Throttle(limit=30, window=60)
    reset_throttle = Throttle(limit=3, window=300)
    register_throttle = Throttle(limit=5, window=3600)  # cadastros vindos pela rede, por endereço
    unknown_login_throttle = Throttle(limit=10, window=60)
    decoy_hash = encode_password(secrets.token_urlsafe(24))
    trophy_throttle = Throttle(limit=20, window=300)  # listas, importações e sincronizações de troféus por perfil
    trophy_view_throttle = Throttle(limit=60, window=300)  # visualizador de conquistas por jogo
    complete_throttle = Throttle(limit=3, window=600)  # capas em lote pela Steam: dezenas de pedidos por execução
    achievements_cache = Cache(60 * 60)  # esquema e raridade global por jogo (nunca o estado do jogador)
    steam_logins = steam_login.PendingLogins()
    video_cache = Cache(videos.CACHE_SECONDS)
    video_search_throttle = Throttle(limit=10, window=600)  # o limite gratuito do Google é do dia e vale para todos os perfis
    video_info_throttle = Throttle(limit=120, window=60)
    app.state.db = db
    app.state.sessions = sessions
    app.state.network = network
    app.state.runtime = {'instalado': False, 'versao': '0.3.0', 'build': 'dev', 'pasta_dados': str(db.directory), 'pasta_app': '', 'importado': False}
    app.state.updater = None  # definido por desktop.py no aplicativo instalado
    app.state.shutdown = None
    app.add_middleware(CORSMiddleware, allow_origins=ORIGINS, allow_methods=['GET', 'POST', 'PATCH', 'PUT', 'DELETE'], allow_headers=['Authorization', 'Content-Type'])
    app.add_middleware(LocalRequests, allowed_hosts=network.allowed_hosts)
    bearer = HTTPBearer(auto_error=False)

    def current_user(request: Request, credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)]):
        user_id = sessions.user(credentials.credentials) if credentials and credentials.scheme.lower() == 'bearer' else None
        row = None
        if user_id is not None:
            with db.connection() as conn:
                row = conn.execute('SELECT papel,situacao,permissoes FROM usuarios WHERE id=?', (user_id,)).fetchone()
        if row is None or row['situacao'] != 'ativo':
            raise HTTPException(401, 'Selecione seu perfil e entre novamente.', headers={'WWW-Authenticate': 'Bearer'})
        needed = accounts.required_permission(request.method, request.url.path)
        if needed and not accounts.permissions(row)[needed]:
            raise HTTPException(403, 'Seu perfil não tem acesso a esta parte. Peça ao administrador.')
        return user_id

    User = Annotated[int, Depends(current_user)]

    @app.exception_handler(RequestValidationError)
    async def validation_error(request, exc):
        # Never reflect password values from Pydantic's default 'input' error field.
        return JSONResponse({'detail': [{'loc': e['loc'], 'msg': e['msg']} for e in exc.errors()]}, status_code=422)

    @app.exception_handler(sqlite3.OperationalError)
    async def database_error(request, exc):
        return JSONResponse({'detail': 'Banco temporariamente indisponível. Tente novamente.'}, status_code=503)

    @app.get('/api/saude')
    def health():
        with db.connection() as conn:
            version = conn.execute('PRAGMA user_version').fetchone()[0]
        return {'status': 'ok', 'versao': '0.3.0', 'banco': 'SQLite', 'schema': version, 'build': app.state.runtime.get('build', 'dev'), 'instalado': app.state.runtime.get('instalado', False)}

    def client_host(request: Request) -> str:
        return request.client.host if request.client else ''

    def from_this_computer(request: Request) -> bool:
        return not accounts.is_remote(client_host(request), request.headers)

    # Contas ainda não aprovadas ou bloqueadas recebem o motivo só depois de acertar a senha.
    NOT_ACTIVE = {'pendente': 'Seu cadastro ainda aguarda a aprovação do administrador.', 'bloqueado': 'Este perfil está bloqueado. Fale com o administrador.'}

    @app.get('/api/perfis')
    def profiles(request: Request):
        # A lista de nomes só aparece neste computador; pela rede (e de fora, no futuro) a pessoa digita e-mail ou nome.
        if not from_this_computer(request):
            return []
        with db.connection() as conn:
            return [dict(r) for r in conn.execute("SELECT id,nome,avatar_id FROM usuarios WHERE situacao='ativo' ORDER BY nome_chave")]

    @app.post('/api/perfis', status_code=201)
    def create_profile(model: ProfileCreate, request: Request):
        """Cadastro. O primeiro perfil (só neste computador) é o administrador; os demais ficam pendentes de aprovação."""
        host = client_host(request)
        remote = not from_this_computer(request)
        if remote and not register_throttle.allow(hash(host)):
            raise HTTPException(429, 'Muitos cadastros seguidos. Tente novamente mais tarde.', headers={'Retry-After': '3600'})
        encoded = encode_password(model.senha)
        with db.connection() as conn:
            conn.execute('BEGIN IMMEDIATE')
            first = conn.execute('SELECT count(*) FROM usuarios').fetchone()[0] == 0
            if first and remote:
                raise HTTPException(403, 'O primeiro perfil precisa ser criado no computador onde o Nexus está instalado.')
            email = ''
            if model.email or not first:
                try:
                    email = accounts.clean_email(model.email)
                except ValueError as exc:
                    raise HTTPException(422, str(exc)) from exc
            problem = accounts.password_problem(model.senha, model.nome, email)
            if problem:
                raise HTTPException(422, problem)
            if not first and conn.execute("SELECT count(*) FROM usuarios WHERE situacao='pendente'").fetchone()[0] >= accounts.MAX_PENDING:
                raise HTTPException(429, 'Há cadastros demais aguardando aprovação. Fale com o administrador.')
            role, state = ('admin', 'ativo') if first else ('usuario', 'pendente')
            try:
                cursor = conn.execute('INSERT INTO usuarios(nome,nome_chave,senha_hash,email,papel,situacao) VALUES(?,?,?,?,?,?)',
                                      (model.nome, normalize(model.nome), encoded, email, role, state))
            except sqlite3.IntegrityError as exc:
                raise HTTPException(409, 'Já existe um cadastro com esse nome ou e-mail.') from exc
        logging.getLogger('nexus.conta').warning('Cadastro criado (%s).', state)
        return {'id': cursor.lastrowid, 'nome': model.nome, 'avatar_id': None, 'situacao': state}

    @app.post('/api/sessao')
    def login(model: Login, request: Request):
        if bool(model.perfil_id) == bool(model.identificador.strip()):
            raise HTTPException(422, 'Informe o perfil ou o e-mail/nome.')
        # Lock makes login atomic with password change/session revocation.
        with sessions.lock:
            with db.connection() as conn:
                if model.perfil_id:
                    profile = conn.execute('SELECT * FROM usuarios WHERE id=?', (model.perfil_id,)).fetchone()
                else:
                    typed = model.identificador.strip()
                    profile = (conn.execute("SELECT * FROM usuarios WHERE email<>'' AND email=?", (typed.lower(),)).fetchone() if '@' in typed else None) \
                        or conn.execute('SELECT * FROM usuarios WHERE nome_chave=?', (normalize(typed),)).fetchone()
            if profile:
                if not sessions.allow_attempt(profile['id']):
                    raise HTTPException(429, 'Muitas tentativas. Aguarde um minuto.', headers={'Retry-After': '60'})
            elif not unknown_login_throttle.allow(hash(client_host(request))):
                raise HTTPException(429, 'Muitas tentativas. Aguarde um minuto.', headers={'Retry-After': '60'})
            # A conta inexistente também paga o custo da verificação, para o tempo de resposta não revelar quem existe.
            if not check_password(model.senha, profile['senha_hash'] if profile else decoy_hash) or not profile:
                raise HTTPException(401, 'Perfil ou senha incorretos.')
            sessions.clear_attempts(profile['id'])
            if profile['situacao'] != 'ativo':
                raise HTTPException(403, NOT_ACTIVE[profile['situacao']])
            result = {'token': sessions.create(profile['id']), 'expira_em_segundos': 43200, 'perfil': {k: profile[k] for k in ('id', 'nome', 'avatar_id')}, 'aparelho_token': None, 'aparelho_id': None}
            if model.lembrar:
                with db.connection() as conn:
                    device = remember_device(conn, profile['id'], model.aparelho.strip() or 'Aparelho sem nome')
                result.update({'aparelho_token': device['token'], 'aparelho_id': device['id']})
            return result

    @app.post('/api/sessao/aparelho')
    def login_with_device(model: DeviceToken, request: Request):
        # "Lembrar neste aparelho": a credencial é trocada a cada uso, então uma cópia antiga para de valer.
        if not device_throttle.allow(hash(request.client.host if request.client else '')):
            raise HTTPException(429, 'Muitas tentativas. Aguarde um minuto.', headers={'Retry-After': '60'})
        with sessions.lock, db.connection() as conn:
            device = device_login(conn, model.token)
            if not device:
                raise HTTPException(401, 'Este aparelho não está mais lembrado. Entre com a senha.')
            profile = conn.execute("SELECT id,nome,avatar_id FROM usuarios WHERE id=? AND situacao='ativo'", (device['user_id'],)).fetchone()
            if not profile:
                raise HTTPException(401, 'Perfil não encontrado.')
            return {'token': sessions.create(profile['id']), 'expira_em_segundos': 43200, 'perfil': dict(profile), 'aparelho_token': device['token'], 'aparelho_id': device['id']}

    @app.get('/api/conta/aparelhos')
    def devices(user_id: User):
        with db.connection() as conn:
            return list_devices(conn, user_id)

    @app.delete('/api/conta/aparelhos/{device_id}', status_code=204)
    def forget_one_device(device_id: int, user_id: User):
        with db.connection() as conn:
            if not forget_device(conn, user_id, device_id):
                raise HTTPException(404, 'Aparelho não encontrado.')

    @app.delete('/api/conta/aparelhos', status_code=204)
    def forget_every_device(user_id: User):
        with db.connection() as conn:
            forget_devices(conn, user_id)

    @app.delete('/api/sessao', status_code=204)
    def logout(user_id: User, credentials: Annotated[HTTPAuthorizationCredentials, Depends(bearer)]):
        sessions.revoke(credentials.credentials)

    def own_account(conn, user_id: int) -> dict:
        return dict(conn.execute('SELECT id,nome,avatar_id,email FROM usuarios WHERE id=?', (user_id,)).fetchone())

    @app.get('/api/conta')
    def account(user_id: User):
        with db.connection() as conn:
            return own_account(conn, user_id)

    @app.put('/api/conta/entrada')
    def change_entry(model: EntryChange, user_id: User):
        """A própria pessoa, inclusive o administrador, muda o nome de entrada e o e-mail confirmando a senha atual.

        Senha errada responde 403: para a interface, 401 quer dizer que a sessão terminou.
        """
        with sessions.lock:
            if not sessions.allow_attempt(user_id):
                raise HTTPException(429, 'Muitas tentativas. Aguarde um minuto.', headers={'Retry-After': '60'})
            with db.connection() as conn:
                conn.execute('BEGIN IMMEDIATE')
                row = conn.execute('SELECT nome,senha_hash FROM usuarios WHERE id=?', (user_id,)).fetchone()
                if not check_password(model.senha_atual, row['senha_hash']):
                    raise HTTPException(403, 'Senha atual incorreta.')
                # Com "@" a entrada procura um e-mail; um nome já gravado assim pode continuar como está.
                if '@' in model.nome and model.nome != row['nome']:
                    raise HTTPException(422, 'O nome de entrada não pode ter "@". Use o campo de e-mail para o e-mail.')
                try:
                    email = accounts.clean_email(model.email) if model.email.strip() else ''
                except ValueError as exc:
                    raise HTTPException(422, str(exc)) from exc
                key = normalize(model.nome)
                if conn.execute('SELECT 1 FROM usuarios WHERE nome_chave=? AND id<>?', (key, user_id)).fetchone():
                    raise HTTPException(409, 'Já existe um cadastro com esse nome.')
                if email and conn.execute('SELECT 1 FROM usuarios WHERE email=? AND id<>?', (email, user_id)).fetchone():
                    raise HTTPException(409, 'Já existe um cadastro com esse e-mail.')
                conn.execute('UPDATE usuarios SET nome=?, nome_chave=?, email=? WHERE id=?', (model.nome, key, email, user_id))
                result = own_account(conn, user_id)
            # Só uma troca concluída zera a contagem: recusas por nome ou e-mail em uso não podem virar consulta sem limite.
            sessions.clear_attempts(user_id)
        logging.getLogger('nexus.conta').warning('O perfil %s mudou os próprios dados de entrada.', user_id)
        return result

    @app.put('/api/conta/senha', status_code=204)
    def change_password(model: PasswordChange, user_id: User):
        with sessions.lock:
            if not sessions.allow_attempt(user_id):
                raise HTTPException(429, 'Muitas tentativas. Aguarde um minuto.')
            with db.connection() as conn:
                row = conn.execute('SELECT senha_hash FROM usuarios WHERE id=?', (user_id,)).fetchone()
                if not check_password(model.senha_atual, row['senha_hash']):
                    raise HTTPException(401, 'Senha atual incorreta.')
                conn.execute('UPDATE usuarios SET senha_hash=? WHERE id=?', (encode_password(model.nova_senha), user_id))
                forget_devices(conn, user_id)  # Trocar a senha desconecta todos os aparelhos lembrados.
            sessions.revoke_user(user_id)
            sessions.clear_attempts(user_id)

    @app.put('/api/perfis/{profile_id}/redefinir-senha', status_code=204)
    def reset_password(profile_id: int, model: PasswordReset, request: Request):
        # "Esqueci a senha": só deste computador. Quem está no PC já tem acesso aos arquivos da biblioteca; pelo celular ou
        # pela rede a redefinição é recusada. Todas as sessões e aparelhos lembrados do perfil são desconectados e o evento
        # fica no registro do aplicativo.
        if not from_this_computer(request):
            raise HTTPException(403, 'A senha só pode ser redefinida neste computador, não pelo celular ou pela rede.')
        if not reset_throttle.allow(profile_id):
            raise HTTPException(429, 'Muitas redefinições seguidas. Aguarde alguns minutos.', headers={'Retry-After': '300'})
        with sessions.lock:
            with db.connection() as conn:
                profile = conn.execute('SELECT id,nome,papel,recuperacao_hash FROM usuarios WHERE id=?', (profile_id,)).fetchone()
                if not profile:
                    raise HTTPException(404, 'Perfil não encontrado.')
                if profile['papel'] == 'admin' and profile['recuperacao_hash'] and not check_password(model.codigo.strip().upper(), profile['recuperacao_hash']):
                    raise HTTPException(403, 'Para redefinir a senha do administrador, informe o código de recuperação.')
                conn.execute('UPDATE usuarios SET senha_hash=? WHERE id=?', (encode_password(model.nova_senha), profile_id))
                forget_devices(conn, profile_id)
            sessions.revoke_user(profile_id)
            sessions.clear_attempts(profile_id)
        logging.getLogger('nexus.conta').warning('Senha do perfil "%s" redefinida neste computador.', profile['nome'])

    def admin_here(request: Request, user_id: User) -> int:
        """Administração: só o administrador, e só neste computador."""
        if not from_this_computer(request):
            raise HTTPException(403, 'A administração só pode ser feita no computador onde o Nexus está instalado.')
        with db.connection() as conn:
            if conn.execute('SELECT papel FROM usuarios WHERE id=?', (user_id,)).fetchone()['papel'] != 'admin':
                raise HTTPException(403, 'Só o administrador pode fazer isto.')
        return user_id

    Admin = Annotated[int, Depends(admin_here)]

    def other_account(conn, target: int):
        row = conn.execute('SELECT * FROM usuarios WHERE id=?', (target,)).fetchone()
        if not row:
            raise HTTPException(404, 'Perfil não encontrado.')
        if row['papel'] == 'admin':
            raise HTTPException(409, 'A conta do administrador não pode ser alterada por aqui.')
        return row

    @app.get('/api/admin/usuarios')
    def admin_users(admin: Admin):
        with db.connection() as conn:
            return {'itens': accounts.listing(conn), 'tem_codigo': bool(conn.execute('SELECT recuperacao_hash FROM usuarios WHERE id=?', (admin,)).fetchone()[0])}

    @app.patch('/api/admin/usuarios/{target}')
    def admin_update(target: int, model: AdminUpdate, admin: Admin):
        with sessions.lock:
            with db.connection() as conn:
                row = other_account(conn, target)
                if model.situacao:
                    conn.execute('UPDATE usuarios SET situacao=? WHERE id=?', (model.situacao, target))
                if model.permissoes is not None:
                    merged = {**{k: v for k, v in accounts.permissions(row).items() if k in accounts.GRANTABLE}, **model.permissoes}
                    conn.execute('UPDATE usuarios SET permissoes=? WHERE id=?', (json.dumps(merged), target))
                if model.email is not None:
                    try:
                        conn.execute('UPDATE usuarios SET email=? WHERE id=?', (accounts.clean_email(model.email) if model.email.strip() else '', target))
                    except ValueError as exc:
                        raise HTTPException(422, str(exc)) from exc
                    except sqlite3.IntegrityError as exc:
                        raise HTTPException(409, 'Já existe um cadastro com esse e-mail.') from exc
                if model.situacao == 'bloqueado':
                    forget_devices(conn, target)
                result = next(item for item in accounts.listing(conn) if item['id'] == target)
            if model.situacao == 'bloqueado':
                sessions.revoke_user(target)
        logging.getLogger('nexus.conta').warning('Administrador alterou o perfil %s (situação %s).', target, result['situacao'])
        return result

    @app.put('/api/admin/usuarios/{target}/senha', status_code=204)
    def admin_password(target: int, model: PasswordReset, admin: Admin):
        with sessions.lock:
            with db.connection() as conn:
                row = other_account(conn, target)
                problem = accounts.password_problem(model.nova_senha, row['nome'], row['email'])
                if problem:
                    raise HTTPException(422, problem)
                conn.execute('UPDATE usuarios SET senha_hash=? WHERE id=?', (encode_password(model.nova_senha), target))
                forget_devices(conn, target)
            sessions.revoke_user(target)
            sessions.clear_attempts(target)
        logging.getLogger('nexus.conta').warning('Administrador redefiniu a senha do perfil %s.', target)

    @app.delete('/api/admin/usuarios/{target}', status_code=204)
    def admin_refuse(target: int, admin: Admin):
        """Recusar um cadastro pendente. Contas já usadas não são apagadas (bloqueie), para ninguém perder jogos."""
        with db.connection() as conn:
            conn.execute('BEGIN IMMEDIATE')
            row = other_account(conn, target)
            if row['situacao'] != 'pendente':
                raise HTTPException(409, 'Só cadastros pendentes podem ser recusados. Para os demais, use Bloquear.')
            conn.execute('DELETE FROM usuarios WHERE id=?', (target,))

    @app.post('/api/admin/codigo-recuperacao')
    def admin_recovery_code(model: AdminConfirm, admin: Admin):
        """Gera o código que passa a ser exigido para redefinir a senha do administrador. É mostrado uma única vez."""
        with sessions.lock:
            if not sessions.allow_attempt(admin):
                raise HTTPException(429, 'Muitas tentativas. Aguarde um minuto.', headers={'Retry-After': '60'})
            with db.connection() as conn:
                if not check_password(model.senha_atual, conn.execute('SELECT senha_hash FROM usuarios WHERE id=?', (admin,)).fetchone()[0]):
                    raise HTTPException(401, 'Senha atual incorreta.')
                alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
                code = '-'.join(''.join(secrets.choice(alphabet) for _ in range(4)) for _ in range(4))
                conn.execute('UPDATE usuarios SET recuperacao_hash=? WHERE id=?', (encode_password(code), admin))
            sessions.clear_attempts(admin)
        return {'codigo': code}

    @app.put('/api/conta/avatar')
    def avatar(model: ImageRef, user_id: User):
        # Define a foto ativa. Uma imagem fora da galeria entra na primeira posição livre; com cinco ocupadas, a interface pede qual substituir.
        with db.connection() as conn:
            validate_image(conn, model.imagem_id, user_id, 'avatar')
            if model.imagem_id:
                avatars.ensure_in_gallery(conn, user_id, model.imagem_id)
            conn.execute('UPDATE usuarios SET avatar_id=? WHERE id=?', (model.imagem_id, user_id))
        return {'avatar_id': model.imagem_id}

    @app.get('/api/conta/avatares')
    def avatar_gallery(user_id: User):
        with db.connection() as conn:
            return avatars.gallery(conn, user_id)

    @app.put('/api/conta/avatares/{posicao}')
    def avatar_slot(posicao: int, model: AvatarSlot, user_id: User):
        if not 1 <= posicao <= avatars.SLOTS:
            raise HTTPException(422, 'Posição inválida.')
        with db.connection() as conn:
            validate_image(conn, model.imagem_id, user_id, 'avatar')
            return avatars.set_slot(conn, user_id, posicao, model.imagem_id)

    @app.delete('/api/conta/avatares/{posicao}')
    def avatar_slot_remove(posicao: int, user_id: User):
        with db.connection() as conn:
            return avatars.remove_slot(conn, user_id, posicao)

    @app.get('/api/avatares/jogos')
    def avatar_game_art(user_id: User, categoria: Literal['todos', 'biblioteca', 'quero', 'favoritos'] = 'todos',
                        busca: str = Query('', max_length=150), pagina: int = Query(1, ge=1, le=100000),
                        limite: int = Query(18, ge=1, le=36)):
        with db.connection() as conn:
            return avatars.game_art(conn, user_id, categoria, busca, pagina, limite)

    @app.get('/api/avatares/busca')
    def avatar_search(user_id: User, termo: str = Query(..., min_length=2, max_length=80)):
        if not cover_throttle.allow(user_id):
            raise HTTPException(429, 'Muitas buscas seguidas. Aguarde um minuto.', headers={'Retry-After': '60'})
        try:
            return {'itens': avatars.search_commons(termo.strip())}
        except (ValueError, OSError, http.client.HTTPException) as exc:
            raise HTTPException(503, f'Busca de imagens indisponível no momento ({exc}).') from exc

    @app.get('/api/conta/preferencias')
    def preferences(user_id: User):
        with db.connection() as conn:
            row = conn.execute('SELECT preferencias FROM usuarios WHERE id=?', (user_id,)).fetchone()
        try:
            stored = json.loads(row['preferencias'] or '{}')
        except ValueError:
            stored = {}
        return PreferencesInput.model_validate({k: v for k, v in stored.items() if k in PreferencesInput.model_fields}).model_dump()

    @app.put('/api/conta/preferencias')
    def save_preferences(model: PreferencesInput, user_id: User):
        with db.connection() as conn:
            conn.execute('UPDATE usuarios SET preferencias=? WHERE id=?', (json.dumps(model.model_dump(), ensure_ascii=False), user_id))
        return model.model_dump()

    @app.get('/api/acesso-rede')
    def network_status(request: Request, user_id: User):
        return {**network.status(), 'local': from_this_computer(request)}

    @app.put('/api/acesso-rede')
    def network_update(model: NetworkInput, request: Request, user_id: User):
        # Only the computer that owns the library may expose it; a phone cannot widen its own access.
        if not from_this_computer(request):
            raise HTTPException(403, 'O acesso pelo celular só pode ser alterado neste computador.')
        try:
            if model.ativo:
                network.enable(model.porta or network.settings['porta'])
            else:
                network.disable()
        except RuntimeError as exc:
            raise HTTPException(409, str(exc)) from exc
        return {**network.status(), 'local': True}

    @app.get('/api/acesso-rede/ca.crt')
    def network_authority():
        # Public certificate only; the private key never leaves the data directory.
        path = network.certificates.ca_cert
        if not path.is_file():
            raise HTTPException(404, 'O certificado ainda não foi gerado. Ligue o acesso pelo celular no computador.')
        return FileResponse(path, media_type='application/x-x509-ca-cert', filename='nexus-ca.crt')

    @app.get('/api/resumo')
    def summary(user_id: User):
        with db.connection() as conn:
            row = conn.execute('SELECT count(*) total, coalesce(sum(progresso>0 AND progresso<100),0) em_andamento, coalesce(sum(progresso=100),0) concluidos, coalesce(sum(favorito),0) favoritos FROM jogos WHERE usuario_id=?', (user_id,)).fetchone()
            collections = conn.execute('SELECT count(*) FROM colecoes WHERE usuario_id=?', (user_id,)).fetchone()[0]
            account_row = conn.execute('SELECT papel,permissoes FROM usuarios WHERE id=?', (user_id,)).fetchone()
            shelves = {shelf: 0 for shelf in SHELVES}
            shelves.update({r['situacao']: r['total'] for r in conn.execute(f'SELECT {SHELF_SQL} situacao, count(*) total FROM jogos WHERE usuario_id=? GROUP BY 1', (user_id,))})
            platforms = [r['plataforma'] for r in conn.execute('SELECT plataforma, count(*) total FROM jogos WHERE usuario_id=? GROUP BY plataforma ORDER BY total DESC, plataforma', (user_id,))]
            numbers = conn.execute('SELECT coalesce(sum(minutos_jogados),0) minutos, coalesce(sum(trofeus_obtidos),0) trofeus_obtidos, '
                                   'coalesce(sum(trofeus_total),0) trofeus_total, coalesce(sum(trofeus_total>0 AND trofeus_obtidos=trofeus_total),0) platinados '
                                   'FROM jogos WHERE usuario_id=?', (user_id,)).fetchone()
        return {**dict(row), **dict(numbers), 'colecoes': collections, 'situacoes': shelves, 'plataformas': platforms,
                'acesso': {'papel': account_row['papel'], 'permissoes': accounts.permissions(account_row)}}

    @app.get('/api/sugestao')
    def suggestion(user_id: User, tempo: Literal['qualquer', 'curto', 'medio', 'longo'] = 'qualquer', exceto: int | None = Query(None, gt=0)):
        """"O que jogar agora?": sorteia um jogo de "quero jogar" ou pausado; o filtro de tempo usa a história principal da ficha."""
        base = f"usuario_id=? AND {SHELF_SQL} IN ('quero','pausado')"
        minutes = "json_extract(ficha,'$.tempo_historia')"
        limits = {'curto': f'{minutes}<=600', 'medio': f'{minutes}>600 AND {minutes}<=1800', 'longo': f'{minutes}>1800'}
        where, params = base, [user_id]
        if tempo != 'qualquer':
            where += f' AND {limits[tempo]}'
        with db.connection() as conn:
            candidates = conn.execute(f'SELECT count(*) FROM jogos WHERE {where}', params).fetchone()[0]
            timed = conn.execute(f'SELECT count(*) FROM jogos WHERE {base} AND {minutes} IS NOT NULL', (user_id,)).fetchone()[0]
            if exceto and candidates > 1:  # "outro" nunca repete o que acabou de ser mostrado quando há alternativa
                where, params = where + ' AND id<>?', [*params, exceto]
            row = conn.execute(f'SELECT {SUMMARY_COLUMNS} FROM jogos WHERE {where} ORDER BY random() LIMIT 1', params).fetchone()
        return {'jogo': game_result(row) if row else None, 'candidatos': candidates, 'com_tempo': timed}

    @app.get('/api/jogos')
    def games(user_id: User, busca: str = Query('', max_length=150), genero: str = Query('', max_length=80), favorito: bool = False,
              colecao_id: int | None = Query(None, gt=0), limite: int = Query(40, ge=1, le=100), pagina: int = Query(1, ge=1, le=100000),
              ordenacao: Literal['minha', 'nome', 'recentes', 'progresso', 'colecao'] = 'minha',
              situacao: Literal['', 'jogando', 'quero', 'pausado', 'zerado', 'abandonado', 'desejo'] = '', plataforma: str = Query('', max_length=30)):
        # 'minha' = ordem manual da biblioteca (posicao); 'colecao' = sequência dentro da coleção (ordem), usada ao abrir uma pasta.
        orders = {'minha': 'posicao,id', 'nome': 'nome_chave,id', 'recentes': 'atualizado DESC,id DESC', 'progresso': 'progresso DESC,nome_chave,id', 'colecao': 'ordem,nome_chave,id'}
        order_by = orders[ordenacao]
        clauses, params = ['usuario_id=?'], [user_id]
        if busca:
            key = normalize(busca).replace('\\', '\\\\').replace('%', '\\%').replace('_', '\\_')
            clauses.append("nome_chave LIKE ? ESCAPE '\\'")
            params.append('%' + key + '%')
        if genero:
            clauses.append('genero=?')
            params.append(genero)
        if favorito:
            clauses.append('favorito=1')
        if situacao:
            clauses.append(f'{SHELF_SQL}=?')
            params.append(situacao)
        if plataforma:
            clauses.append('plataforma=?')
            params.append(plataforma)
        if colecao_id is not None:
            clauses.append('colecao_id=?')
            params.append(colecao_id)
        where = ' AND '.join(clauses)
        with db.connection() as conn:
            total = conn.execute('SELECT count(*) FROM jogos WHERE ' + where, params).fetchone()[0]
            rows = conn.execute(f'SELECT {SUMMARY_COLUMNS} FROM jogos WHERE {where} ORDER BY {order_by} LIMIT ? OFFSET ?', (*params, limite, (pagina - 1) * limite))
            return {'itens': [game_result(row) for row in rows], 'total': total, 'pagina': pagina, 'limite': limite}

    @app.get('/api/destaques')
    def highlights(user_id: User):
        with db.connection() as conn:
            return [game_result(row) for row in conn.execute(f"SELECT {SUMMARY_COLUMNS} FROM jogos WHERE usuario_id=? AND progresso>0 AND progresso<100 AND status_avancado NOT IN ('Concluído','Abandonado','Pausado','Na fila') ORDER BY progresso DESC,nome_chave,id LIMIT 20", (user_id,))]

    @app.put('/api/jogos/ordem')
    def order_games(model: OrderInput, user_id: User):
        """Ordem manual da biblioteca: atômica e limitada ao perfil autenticado; a sequência das coleções (`ordem`) não muda."""
        with db.connection() as conn:
            return {'total': reorder_games(conn, user_id, model.ids)}

    @app.post('/api/jogos', status_code=201)
    def create_game(model: GameInput, user_id: User):
        with db.connection() as conn:
            return save_game(conn, model, user_id)

    @app.get('/api/jogos/{game_id}')
    def game(game_id: int, user_id: User):
        with db.connection() as conn:
            return game_result(owned(conn, 'jogos', game_id, user_id))

    @app.patch('/api/jogos/{game_id}')
    def patch_game(game_id: int, patch: dict, user_id: User):
        unknown = set(patch) - set(GameInput.model_fields)
        if unknown:
            raise HTTPException(422, 'Campos de jogo desconhecidos.')
        with db.connection() as conn:
            conn.execute('BEGIN IMMEDIATE')
            previous = game_result(owned(conn, 'jogos', game_id, user_id))
            previous = {k: v for k, v in previous.items() if k in GameInput.model_fields}
            try:
                model = GameInput.model_validate({**previous, **patch})
            except ValidationError as exc:
                raise HTTPException(422, [{'loc': e['loc'], 'msg': e['msg']} for e in exc.errors()]) from exc
            return save_game(conn, model, user_id, game_id)

    @app.delete('/api/jogos/{game_id}', status_code=204)
    def delete_game(game_id: int, user_id: User):
        with db.connection() as conn:
            owned(conn, 'jogos', game_id, user_id)
            conn.execute('DELETE FROM jogos WHERE id=? AND usuario_id=?', (game_id, user_id))

    # Aba Guia: só o dono do jogo lê e grava. Não depende da permissão de troféus nem muda os dados do jogo.

    @app.get('/api/jogos/{game_id}/guia')
    def read_guide(game_id: int, user_id: User):
        with db.connection() as conn:
            owned(conn, 'jogos', game_id, user_id)
            return guides.read(conn, game_id)

    @app.put('/api/jogos/{game_id}/guia')
    def save_guide(game_id: int, model: guides.GuiaSave, user_id: User):
        with db.connection() as conn:
            conn.execute('BEGIN IMMEDIATE')
            owned(conn, 'jogos', game_id, user_id)
            saved = guides.save(conn, game_id, model)
            if saved is None:
                raise HTTPException(409, guides.CONFLICT)
            return saved

    @app.get('/api/colecoes')
    def collections(user_id: User):
        with db.connection() as conn:
            rows = conn.execute('SELECT c.id,c.nome,c.capa_id,count(j.id) total FROM colecoes c LEFT JOIN jogos j ON j.colecao_id=c.id AND j.usuario_id=c.usuario_id WHERE c.usuario_id=? GROUP BY c.id ORDER BY c.nome_chave', (user_id,)).fetchall()
            result = []
            for row in rows:
                covers = conn.execute('SELECT capa_id FROM jogos WHERE usuario_id=? AND colecao_id=? AND capa_id IS NOT NULL ORDER BY ordem,nome_chave,id LIMIT 4', (user_id, row['id']))
                result.append({**dict(row), 'mosaico': [r['capa_id'] for r in covers]})
            return result

    @app.post('/api/colecoes', status_code=201)
    def create_collection(model: CollectionInput, user_id: User):
        with db.connection() as conn:
            return save_collection(conn, model, user_id)

    @app.put('/api/colecoes/{collection_id}')
    def update_collection(collection_id: int, model: CollectionInput, user_id: User):
        with db.connection() as conn:
            return save_collection(conn, model, user_id, collection_id)

    @app.delete('/api/colecoes/{collection_id}', status_code=204)
    def delete_collection(collection_id: int, user_id: User):
        with db.connection() as conn:
            conn.execute('BEGIN IMMEDIATE')
            owned(conn, 'colecoes', collection_id, user_id)
            conn.execute("UPDATE jogos SET colecao_id=NULL,grupo='' WHERE colecao_id=? AND usuario_id=?", (collection_id, user_id))
            conn.execute('DELETE FROM colecoes WHERE id=? AND usuario_id=?', (collection_id, user_id))

    def process_image(user_id, kind, data, crop):
        try:
            with db.connection() as conn:
                return store_image(conn, db.directory, user_id, kind, data, crop)
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from exc

    @app.post('/api/imagens', status_code=201)
    async def upload(request: Request, user_id: User, tipo: Literal['capa', 'avatar', 'colecao', 'fundo'] = 'capa',
                     x: int | None = Query(None, ge=0), y: int | None = Query(None, ge=0),
                     largura: int | None = Query(None, gt=0), altura: int | None = Query(None, gt=0)):
        values = [x, y, largura, altura]
        if any(v is not None for v in values) and not all(v is not None for v in values):
            raise HTTPException(422, 'Informe x, y, largura e altura para recortar.')
        crop = Crop(x=x, y=y, width=largura, height=altura) if x is not None else None
        data = await request.body()
        return await run_in_threadpool(process_image, user_id, tipo, data, crop)

    # Manutenção: backup, restauração, integridade e órfãs abrangem todos os perfis, então só o computador pode pedir.
    def this_computer_only(request: Request):
        if not from_this_computer(request):
            raise HTTPException(403, 'Backup e manutenção só podem ser feitos neste computador.')

    def maintenance_call(action, *args):
        if not maintenance.MAINTENANCE.acquire(timeout=1):
            raise HTTPException(409, 'Outra operação de manutenção está em andamento.')
        try:
            return action(*args)
        except FileNotFoundError as exc:
            raise HTTPException(404, str(exc)) from exc
        except (ValueError, zipfile.BadZipFile) as exc:
            raise HTTPException(422, str(exc)) from exc
        except maintenance.RestoreError as exc:
            raise HTTPException(503, str(exc)) from exc
        finally:
            maintenance.MAINTENANCE.release()

    @app.get('/api/manutencao/backups')
    def backups(request: Request, user_id: User):
        this_computer_only(request)
        return {'pasta': str(maintenance.backups_directory(db)), 'itens': maintenance.list_backups(db)}

    @app.post('/api/manutencao/backups', status_code=201)
    def make_backup(request: Request, user_id: User):
        this_computer_only(request)
        return maintenance_call(maintenance.create_backup, db)

    @app.get('/api/manutencao/backups/{nome}')
    def download_backup(nome: str, request: Request, user_id: User):
        this_computer_only(request)
        try:
            path = maintenance.backup_path(db, nome)
        except (ValueError, FileNotFoundError) as exc:
            raise HTTPException(404, 'Backup não encontrado.') from exc
        return FileResponse(path, media_type='application/zip', filename=nome)

    @app.delete('/api/manutencao/backups/{nome}', status_code=204)
    def remove_backup(nome: str, request: Request, user_id: User):
        this_computer_only(request)
        maintenance_call(maintenance.delete_backup, db, nome)

    @app.post('/api/manutencao/backups/{nome}/restaurar')
    def restore(nome: str, request: Request, user_id: User):
        this_computer_only(request)
        result = maintenance_call(maintenance.restore_backup, db, nome)
        sessions.revoke_all()  # os perfis e senhas agora são os do backup
        return result

    @app.get('/api/manutencao/integridade')
    def integrity_check(request: Request, user_id: User):
        this_computer_only(request)
        return maintenance.integrity(db)

    @app.get('/api/manutencao/orfas')
    def orphans(request: Request, user_id: User):
        this_computer_only(request)
        return maintenance.find_orphans(db)

    @app.post('/api/manutencao/orfas/limpar')
    def clean_orphans(request: Request, user_id: User):
        this_computer_only(request)
        return maintenance_call(maintenance.clean_orphans, db)

    # Atualização do aplicativo instalado: verificar, preparar (hash + autoteste), aplicar com confirmação, reverter.
    def updater_or_404():
        updater = app.state.updater
        if updater is None:
            raise HTTPException(404, 'Atualizações automáticas só existem no aplicativo instalado. No modo portátil, recompile e use Abrir Nexus.bat.')
        return updater

    def update_call(action):
        try:
            return action()
        except ValueError as exc:
            raise HTTPException(409, str(exc)) from exc
        except (OSError, zipfile.BadZipFile) as exc:
            raise HTTPException(409, f'Falha na atualização: {exc}') from exc

    def schedule_shutdown():
        shutdown = app.state.shutdown
        if shutdown:
            threading.Timer(1.5, shutdown).start()

    @app.get('/api/atualizacao')
    def update_status(request: Request, user_id: User):
        this_computer_only(request)
        base = {**app.state.runtime, 'instalado': app.state.runtime.get('instalado', False)}
        updater = app.state.updater
        return {**base, **(updater.status() if updater else {'canal': '', 'canal_configurado': False, 'disponivel': None, 'preparada': None, 'anterior': None, 'erro': ''})}

    @app.post('/api/atualizacao/verificar')
    def update_check(request: Request, user_id: User):
        this_computer_only(request)
        updater = updater_or_404()
        return update_call(updater.check)

    @app.post('/api/atualizacao/preparar')
    def update_prepare(request: Request, user_id: User):
        this_computer_only(request)
        updater = updater_or_404()
        return update_call(updater.prepare)

    @app.post('/api/atualizacao/aplicar')
    def update_apply(request: Request, user_id: User):
        this_computer_only(request)
        updater = updater_or_404()
        result = update_call(updater.apply)
        schedule_shutdown()
        return {'aplicando': result['aplicando'], 'fechando': app.state.shutdown is not None}

    @app.post('/api/atualizacao/reverter')
    def update_rollback(request: Request, user_id: User):
        this_computer_only(request)
        updater = updater_or_404()
        update_call(updater.rollback)
        schedule_shutdown()
        return {'revertendo': True, 'fechando': app.state.shutdown is not None}

    @app.get('/api/capas/busca')
    def cover_search(user_id: User, nome: str = Query(..., min_length=2, max_length=120), fonte: Literal['todas', 'steam', 'wikipedia', 'igdb'] = 'todas',
                     plataforma: Literal['todas', 'pc', 'playstation', 'xbox', 'nintendo'] = 'todas'):
        # Fontes públicas sem chave (Steam, Wikipedia/Wikidata) e IGDB opcional com chave local; cada candidato traz um id estável.
        if not cover_throttle.allow(user_id):
            raise HTTPException(429, 'Muitas buscas seguidas. Aguarde um minuto.', headers={'Retry-After': '60'})
        sources = tuple(SOURCES) if fonte == 'todas' else (fonte,)
        result = search_covers(nome.strip(), sources, cache=search_cache, family=plataforma, igdb_config=igdb.load_config(db.directory))
        return {**result, 'igdb_configurada': igdb.configured(db.directory)}

    @app.get('/api/capas/fontes')
    def cover_sources(user_id: User):
        return {'igdb_configurada': igdb.configured(db.directory), 'arquivo_igdb': str(igdb.config_path(db.directory))}

    def external_details(source: str, external_id: str) -> dict:
        try:
            return game_details(source, external_id, cache=details_cache, igdb_config=igdb.load_config(db.directory))
        except (ValueError, OSError, http.client.HTTPException) as exc:
            raise HTTPException(404, f'Não foi possível obter os detalhes deste jogo na fonte ({exc}).') from exc

    @app.get('/api/capas/detalhes')
    def cover_details(user_id: User, fonte: Literal['steam', 'wikipedia', 'igdb'], id: str = Query(..., min_length=1, max_length=64, pattern=r'^[A-Za-z0-9:_-]+$'), jogo_id: int | None = Query(None, gt=0)):
        if not details_throttle.allow(user_id):
            raise HTTPException(429, 'Muitas consultas seguidas. Aguarde um minuto.', headers={'Retry-After': '60'})
        details = external_details(fonte, id)
        with db.connection() as conn:
            return {'detalhes': details, 'duplicado_em': find_duplicate(conn, user_id, fonte, id, jogo_id)}

    @app.post('/api/capas/aplicar', status_code=201)
    def cover_apply(model: CandidateRef, user_id: User):
        """Escolha de um resultado: a ficha e a capa vêm do mesmo identificador; a URL da imagem é montada pelo serviço.

        Nada é gravado no jogo aqui: a interface preenche o formulário e só persiste em "Salvar jogo".
        """
        if not details_throttle.allow(user_id):
            raise HTTPException(429, 'Muitas consultas seguidas. Aguarde um minuto.', headers={'Retry-After': '60'})
        details = external_details(model.fonte, model.id)
        image, image_error = None, ''
        if details.get('imagem'):
            try:
                image = process_image(user_id, 'capa', download_cover(details), None)
            except (ValueError, OSError, http.client.HTTPException, HTTPException) as exc:
                image_error = 'A capa desta fonte não pôde ser baixada; os dados foram preenchidos mesmo assim.'
                if isinstance(exc, HTTPException) and exc.status_code >= 500:
                    raise
        else:
            image_error = 'Esta fonte não tem capa para o jogo; escolha outra capa, um arquivo ou um link.'
        background = None
        if details.get('fundo'):
            try:
                background = process_image(user_id, 'fundo', download_cover(details, 'fundo'), None)
            except (ValueError, OSError, http.client.HTTPException, HTTPException) as exc:
                if isinstance(exc, HTTPException) and exc.status_code >= 500:
                    raise  # sem fundo a página usa a capa desfocada
        with db.connection() as conn:
            duplicate = find_duplicate(conn, user_id, model.fonte, model.id, model.jogo_id)
        return {'detalhes': details, 'imagem': image, 'fundo': background, 'erro_capa': image_error, 'duplicado_em': duplicate}

    @app.post('/api/capas/completar')
    def cover_complete(user_id: User):
        """Capas em lote pela Steam para os jogos sem capa e sem fonte: só quando o nome bate exatamente com um resultado.

        Além da capa, o jogo fica ligado ao appid (fonte/id/origem) e os campos de ficha vazios são preenchidos; progresso,
        notas, datas, troféus obtidos e o que já estava preenchido não mudam. Nomes sem correspondência exata voltam na lista
        "escolha no editor", nunca recebem uma capa por palpite. Até 40 jogos por chamada.
        """
        if not complete_throttle.allow(user_id):
            raise HTTPException(429, 'A busca em lote já rodou há pouco. Aguarde alguns minutos.', headers={'Retry-After': '600'})
        with db.connection() as conn:
            rows = [dict(row) for row in conn.execute("SELECT id,nome FROM jogos WHERE usuario_id=? AND capa_id IS NULL AND fonte_externa='' ORDER BY posicao,id LIMIT 41", (user_id,))]
        pending_more = len(rows) > 40
        done, unmatched, failed = [], [], []
        for row in rows[:40]:
            wanted = normalize(row['nome'])
            try:
                candidates = search_covers(row['nome'], ('steam',), cache=search_cache, family='pc')['itens']
            except (ValueError, OSError, http.client.HTTPException):
                failed.append({'id': row['id'], 'nome': row['nome'], 'motivo': 'A Steam não respondeu à busca.'})
                continue
            exact = [item for item in candidates if normalize(item['titulo']) == wanted]
            if len(exact) != 1:
                unmatched.append({'id': row['id'], 'nome': row['nome'], 'motivo': 'Nenhum resultado com o nome exato.' if not exact else 'Mais de um resultado com o mesmo nome.'})
                continue
            try:
                details = external_details('steam', exact[0]['id'])
                image = process_image(user_id, 'capa', download_cover(details), None)
            except (HTTPException, ValueError, OSError, http.client.HTTPException) as exc:
                if isinstance(exc, HTTPException) and exc.status_code >= 500:
                    raise
                logging.getLogger('nexus.capas').warning('Capa em lote de "%s" (appid %s) falhou: %s', row['nome'], exact[0]['id'], exc.detail if isinstance(exc, HTTPException) else exc)
                failed.append({'id': row['id'], 'nome': row['nome'], 'motivo': 'A Steam não forneceu a capa deste jogo.'})
                continue
            with db.connection() as conn:
                conn.execute('BEGIN IMMEDIATE')
                previous = game_result(owned(conn, 'jogos', row['id'], user_id))
                current = {k: v for k, v in previous.items() if k in GameInput.model_fields}
                changes = {'capa_id': image['id'], 'fonte_externa': 'steam', 'id_externo': exact[0]['id'], 'url_origem': details['origem']}
                if details.get('fundo') and not current.get('fundo_id'):
                    try:
                        changes['fundo_id'] = process_image(user_id, 'fundo', download_cover(details, 'fundo'), None)['id']
                    except (ValueError, OSError, http.client.HTTPException, HTTPException) as exc:
                        if isinstance(exc, HTTPException) and exc.status_code >= 500:
                            raise
                for field, value in (('genero', details['genero']), ('data_lancamento', details['data_lancamento']), ('desenvolvedor', ', '.join(details['desenvolvedores'])[:200]),
                                     ('publicadora', ', '.join(details['publicadoras'])[:200]), ('descricao', details['descricao'])):
                    if value and not current.get(field):
                        changes[field] = value
                if details.get('trofeus_total') and not current['trofeus_total']:
                    changes.update(trofeus_total=details['trofeus_total'], trofeus_fonte=details['trofeus_fonte'], trofeus_escopo=details['trofeus_escopo'], trofeus_consultado_em=details['trofeus_consultado_em'])
                sheet = dict(current.get('ficha') or {})
                for key, value in (details.get('ficha') or {}).items():
                    if value not in (None, '', []) and sheet.get(key) in (None, '', []):
                        sheet[key] = value
                changes['ficha'] = sheet
                try:
                    model = GameInput.model_validate({**current, **changes})
                except ValidationError:
                    failed.append({'id': row['id'], 'nome': row['nome'], 'motivo': 'A ficha da Steam não passou na validação do Nexus.'})
                    continue
                save_game(conn, model, user_id, row['id'])
            done.append({'id': row['id'], 'nome': row['nome'], 'titulo_steam': exact[0]['titulo']})
        return {'atualizados': done, 'sem_correspondencia': unmatched, 'falhas': failed, 'restantes': pending_more}

    @app.get('/api/capas/previa')
    def cover_preview(user_id: User, url: str = Query(..., min_length=12, max_length=2048)):
        # Only the image hosts of the built-in sources; everything else is refused before any connection.
        if not image_throttle.allow(user_id):
            raise HTTPException(429, 'Muitas prévias seguidas. Aguarde um minuto.', headers={'Retry-After': '60'})
        try:
            content_type, data = fetch_preview(url)
        except (ValueError, OSError, http.client.HTTPException) as exc:
            raise HTTPException(404, 'Prévia indisponível.') from exc
        return Response(content=data, media_type=content_type)

    @app.post('/api/imagens/url', status_code=201)
    def upload_url(model: RemoteImage, user_id: User):
        if not image_throttle.allow(user_id):
            raise HTTPException(429, 'Muitos downloads seguidos. Aguarde um minuto.', headers={'Retry-After': '60'})
        try:
            data = download_image(model.url)
        except (ValueError, OSError, http.client.HTTPException) as exc:
            raise HTTPException(422, 'Não foi possível baixar a imagem. Use um link direto HTTPS público para JPEG, PNG ou WebP.') from exc
        return process_image(user_id, model.tipo, data, model.recorte)

    # Troféus por fontes oficiais (Steam Web API e RetroAchievements), com chave pessoal guardada só neste computador.

    def trophy_config_or_409(source: str, user_id: int) -> dict:
        config = trophies.load_config(db.directory, source, user_id)
        if not config:
            raise HTTPException(409, f'{trophies.LABELS[source]} não está vinculada a este perfil. Vincule em Conta e preferências.')
        return config

    def trophy_allow(user_id: int):
        if not trophy_throttle.allow(user_id):
            raise HTTPException(429, 'Muitas consultas de troféus seguidas. Aguarde alguns minutos.', headers={'Retry-After': '300'})

    @app.get('/api/trofeus/fontes')
    def trophy_sources(request: Request, user_id: User):
        return {'fontes': trophies.all_status(db.directory, user_id), 'local': from_this_computer(request),
                'chave_compartilhada': trophies.load_shared_key(db.directory) is not None}

    # Vídeos da Guia. A chave do YouTube é do administrador e nunca volta ao navegador; título, canal e capa ficam só em memória.

    @app.get('/api/admin/youtube-chave')
    def youtube_key_status(admin_id: Admin):
        return {'configurada': videos.load_key(db.directory) is not None}

    @app.put('/api/admin/youtube-chave')
    def youtube_key_save(model: videos.YoutubeKeyInput, admin_id: Admin):
        trophy_allow(admin_id)
        try:
            api_key = videos.validate_key(model.api_key)
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from exc
        warning = ''
        try:
            videos.check_key(api_key)
        except videos.VideoError as exc:
            if exc.codigo == 'recusada':
                raise HTTPException(422, 'O Google recusou a chave. Confira se copiou a chave inteira e se a "YouTube Data API v3" está ativada no projeto.') from exc
            warning = str(exc)
        videos.save_key(db.directory, api_key)
        video_cache.items.clear()
        return {'configurada': True, 'aviso': warning}

    @app.delete('/api/admin/youtube-chave', status_code=204)
    def youtube_key_remove(admin_id: Admin):
        videos.remove_key(db.directory)
        video_cache.items.clear()

    @app.get('/api/videos/chave')
    def youtube_key_available(user_id: User):
        return {'configurada': videos.load_key(db.directory) is not None}

    @app.post('/api/videos/buscar')
    def video_search(model: videos.VideoSearchInput, user_id: User):
        """Só quando a pessoa toca em "Procurar vídeos". O texto vai ao Google; nada entra no guia sozinho."""
        with db.connection() as conn:
            owned(conn, 'jogos', model.jogo_id, user_id)
        api_key = videos.load_key(db.directory)
        if not api_key:
            raise HTTPException(409, 'O administrador ainda não guardou a chave do YouTube. Dá para adicionar um vídeo colando o link.')
        if not video_search_throttle.allow(user_id):
            raise HTTPException(429, 'Muitas buscas seguidas. Aguarde alguns minutos.', headers={'Retry-After': '600'})
        key = ('busca', model.texto.casefold())
        items = video_cache.get(key)
        if items is None:
            try:
                items = videos.search(api_key, model.texto)
            except videos.VideoError as exc:
                raise HTTPException(409, str(exc)) from exc
            video_cache.set(key, items)
        return {'itens': items}

    @app.get('/api/videos/info')
    def video_info(user_id: User, tipo: Literal['video', 'playlist'], id: str = Query(..., max_length=64)):
        if not videos.valid_id(tipo, id):
            raise HTTPException(422, 'Endereço de vídeo ou playlist inválido.')
        info = video_cache.get((tipo, id))
        if info is None:
            if not video_info_throttle.allow(user_id):
                raise HTTPException(429, 'Muitas consultas seguidas. Aguarde um minuto.', headers={'Retry-After': '60'})
            try:
                info = videos.details(tipo, id)
            except videos.VideoError as exc:
                raise HTTPException(409, str(exc)) from exc
            video_cache.set((tipo, id), info)
        return info

    # Chave única da Steam: só o administrador, neste computador, grava ou apaga. Ela nunca volta ao navegador.

    @app.get('/api/admin/steam-chave')
    def shared_key_status(admin_id: Admin):
        return {'configurada': trophies.load_shared_key(db.directory) is not None}

    @app.put('/api/admin/steam-chave')
    def shared_key_save(model: SteamKeyInput, admin_id: Admin):
        trophy_allow(admin_id)
        try:
            api_key = trophies.validate_key(model.api_key)
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from exc
        warning = ''
        try:
            trophies.check_shared_key(api_key)
        except trophies.SourceError as exc:
            if exc.codigo == 'credenciais':
                raise HTTPException(422, 'A Steam recusou a chave Web API. Confira se copiou a chave inteira de steamcommunity.com/dev/apikey.') from exc
            warning = str(exc)
        trophies.save_shared_key(db.directory, api_key, admin_id)
        return {'configurada': True, 'aviso': warning}

    @app.delete('/api/admin/steam-chave', status_code=204)
    def shared_key_remove(admin_id: Admin):
        trophies.remove_shared_key(db.directory)

    @app.post('/api/trofeus/steam/entrar')
    def steam_sign_in(request: Request, response: Response, user_id: User):
        """Começa o "Entrar pela Steam" no endereço que a pessoa está usando (computador, rede de casa ou Tailscale)."""
        if not trophies.load_shared_key(db.directory):
            raise HTTPException(409, 'O administrador ainda não guardou a chave da Steam para todos.')
        trophy_allow(user_id)
        state, cookie = steam_logins.start(user_id)
        scheme = request.url.scheme
        base = f'{scheme}://{request.headers["host"]}'  # o Host já foi conferido por LocalRequests
        response.set_cookie(steam_login.COOKIE, cookie, max_age=steam_login.LIFETIME, path='/api/steam', httponly=True, samesite='lax', secure=scheme == 'https')
        return {'url': steam_login.login_url(steam_login.return_address(base, state), base)}

    @app.get('/api/steam/retorno')
    def steam_return(request: Request, estado: str = ''):
        """Volta da página da Steam. Sem sessão (é uma navegação): quem vale é o `estado` somado ao cookie do navegador."""
        def finish(result: str):
            reply = RedirectResponse(f'/?steam={result}', status_code=303)
            reply.delete_cookie(steam_login.COOKIE, path='/api/steam')
            return reply

        user_id = steam_logins.take(estado, request.cookies.get(steam_login.COOKIE, ''))
        if user_id is None:
            return RedirectResponse('/?steam=expirado', status_code=303)
        if request.query_params.get('openid.mode') == 'cancel':
            return finish('cancelado')
        with db.connection() as conn:
            row = conn.execute('SELECT papel,situacao,permissoes FROM usuarios WHERE id=?', (user_id,)).fetchone()
        if row is None or row['situacao'] != 'ativo' or not accounts.permissions(row)['importar'] or not trophies.load_shared_key(db.directory):
            return finish('falhou')
        base = f'{request.url.scheme}://{request.headers.get("host", "")}'
        try:
            steamid = steam_login.verify(request.query_params.multi_items(), steam_login.return_address(base, estado))
        except trophies.SourceError as exc:
            return finish('indisponivel' if exc.codigo == 'indisponivel' else 'falhou')
        trophies.save_steam_link(db.directory, user_id, steamid)
        return finish('ligada')

    @app.put('/api/trofeus/fontes/{fonte}')
    def trophy_link(fonte: TrophySource, model: TrophySourceInput, request: Request, user_id: User):
        """Guarda a chave e a identificação em arquivo local depois de uma consulta de teste; a chave nunca volta ao navegador."""
        if not from_this_computer(request):
            raise HTTPException(403, 'Fontes de troféus só podem ser vinculadas neste computador, não pelo celular ou pela rede.')
        trophy_allow(user_id)
        try:
            config = trophies.validate(fonte, model.api_key, model.identificacao)
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from exc
        warning = ''
        try:
            trophies.list_games(fonte, config, 'recentes')
        except trophies.SourceError as exc:
            if exc.codigo == 'credenciais':
                raise HTTPException(422, str(exc)) from exc
            warning = str(exc)
        trophies.save_config(db.directory, fonte, user_id, config)
        return {**trophies.status(db.directory, fonte, user_id), 'aviso': warning}

    @app.delete('/api/trofeus/fontes/{fonte}', status_code=204)
    def trophy_unlink(fonte: TrophySource, request: Request, user_id: User):
        # Um vínculo sem chave (feito pelo "Entrar pela Steam") pode ser desfeito de onde foi feito, inclusive do celular.
        if not from_this_computer(request) and not trophies.is_keyless_link(db.directory, fonte, user_id):
            raise HTTPException(403, 'Fontes de troféus só podem ser desvinculadas neste computador.')
        trophies.remove_config(db.directory, fonte, user_id)

    @app.get('/api/trofeus/{fonte}/jogos')
    def trophy_games(fonte: TrophySource, user_id: User, modo: Literal['recentes', 'possuidos', 'todos'] = 'recentes'):
        """Jogos da conta vinculada, com a indicação dos que já estão na biblioteca deste perfil."""
        config = trophy_config_or_409(fonte, user_id)
        trophy_allow(user_id)
        try:
            items = trophies.list_games(fonte, config, modo)
        except trophies.SourceError as exc:
            raise HTTPException(409, str(exc)) from exc
        with db.connection() as conn:
            linked = {row['id_externo']: {'id': row['id'], 'nome': row['nome']} for row in conn.execute('SELECT id,nome,id_externo FROM jogos WHERE usuario_id=? AND fonte_externa=?', (user_id, fonte))}
        return {'modo': modo, 'itens': [{**item, 'na_biblioteca': linked.get(item['id'])} for item in items]}

    @app.post('/api/trofeus/{fonte}/importar', status_code=201)
    def trophy_import(fonte: TrophySource, model: TrophyImportInput, user_id: User):
        """Cria jogos a partir da conta vinculada: ficha e capa da fonte, tempo de jogo e troféus da sua conta.

        Só entram identificadores que a própria fonte listou para a conta; jogos já ligados ao mesmo id são ignorados, nunca
        sobrescritos. Progresso, notas, datas e cronograma ficam vazios para você preencher.
        """
        config = trophy_config_or_409(fonte, user_id)
        trophy_allow(user_id)
        if model.colecao_id:
            with db.connection() as conn:
                owned(conn, 'colecoes', model.colecao_id, user_id)
        try:
            available = {item['id']: item for item in trophies.list_games(fonte, config, model.modo)}
        except trophies.SourceError as exc:
            raise HTTPException(409, str(exc)) from exc
        stamp = datetime.now(timezone.utc).isoformat(timespec="seconds")
        imported, skipped = [], []
        for external_id in model.ids:
            item = available.get(external_id)
            if not item:
                skipped.append({'id': external_id, 'nome': '', 'motivo': 'Este jogo não está na lista da sua conta nesta fonte.'})
                continue
            with db.connection() as conn:
                duplicate = find_duplicate(conn, user_id, fonte, external_id)
            if duplicate:
                skipped.append({'id': external_id, 'nome': item['titulo'], 'motivo': f'Já está na biblioteca como "{duplicate["nome"]}".'})
                continue
            details = None
            try:
                details = external_details('steam', external_id) if fonte == 'steam' else trophies.retro_details(config, external_id)
            except (HTTPException, ValueError, OSError, http.client.HTTPException) as exc:
                if isinstance(exc, HTTPException) and exc.status_code >= 500:
                    raise
            image = None
            cover_source = details if details and details.get('imagem') else {'fonte': fonte, 'imagem': item['imagem']}
            try:
                image = process_image(user_id, 'capa', download_cover(cover_source), None)
            except (ValueError, OSError, http.client.HTTPException, HTTPException) as exc:
                if isinstance(exc, HTTPException) and exc.status_code >= 500:
                    raise
            background = None
            if details and details.get('fundo'):
                try:
                    background = process_image(user_id, 'fundo', download_cover(details, 'fundo'), None)
                except (ValueError, OSError, http.client.HTTPException, HTTPException) as exc:
                    if isinstance(exc, HTTPException) and exc.status_code >= 500:
                        raise
            earned = None
            if fonte == 'steam':
                try:
                    earned = trophies.steam_achievements(config, external_id)
                except trophies.SourceError:
                    earned = None
            elif item.get('trofeus_total'):
                earned = {'obtidos': item['trofeus_obtidos'] or 0, 'total': item['trofeus_total'], 'escopo': 'jogo base'}
            data = {'nome': (details or item)['titulo'], 'plataforma': item['plataforma'], 'capa_id': image['id'] if image else None, 'fundo_id': background['id'] if background else None,
                    'fonte_externa': fonte, 'id_externo': external_id, 'url_origem': (details or item)['origem'],
                    'minutos_jogados': item.get('minutos') or 0, 'colecao_id': model.colecao_id}
            if details:
                data.update(genero=details['genero'], data_lancamento=details['data_lancamento'], desenvolvedor=', '.join(details['desenvolvedores'])[:200],
                            publicadora=', '.join(details['publicadoras'])[:200], descricao=details['descricao'])
            if earned:
                data.update(trofeus_obtidos=earned['obtidos'], trofeus_total=earned['total'], trofeus_fonte=fonte, trofeus_escopo=earned['escopo'], trofeus_consultado_em=stamp)
            try:
                game = GameInput.model_validate(data)
            except ValidationError as exc:
                skipped.append({'id': external_id, 'nome': item['titulo'], 'motivo': 'A ficha da fonte não passou na validação do Nexus.'})
                logging.getLogger('nexus.trofeus').warning('Importação de %s %s recusada: %s', fonte, external_id, exc.errors()[0]['msg'] if exc.errors() else exc)
                continue
            with db.connection() as conn:
                saved = save_game(conn, game, user_id)
            imported.append({'id': saved['id'], 'nome': saved['nome'], 'capa': image is not None, 'trofeus': earned is not None})
        return {'importados': imported, 'ignorados': skipped}

    @app.get('/api/trofeus/resumo')
    def trophy_overview(user_id: User):
        """Página Troféus: todos os jogos do perfil com obtidos/total, fonte e platina, mais os totais e as fontes vinculadas."""
        with db.connection() as conn:
            rows = [dict(row) for row in conn.execute(
                'SELECT id,nome,plataforma,capa_id,trofeus_obtidos,trofeus_total,trofeus_fonte,trofeus_consultado_em,fonte_externa,id_externo,favorito '
                'FROM jogos WHERE usuario_id=? ORDER BY (trofeus_total>0 AND trofeus_obtidos=trofeus_total) DESC, '
                'CASE WHEN trofeus_total>0 THEN trofeus_obtidos*1.0/trofeus_total ELSE -1 END DESC, nome LIMIT 2000', (user_id,))]
        items = []
        for row in rows:
            total, earned = row['trofeus_total'], row['trofeus_obtidos']
            items.append({'id': row['id'], 'nome': row['nome'], 'plataforma': row['plataforma'], 'capa_id': row['capa_id'], 'favorito': bool(row['favorito']),
                          'trofeus_obtidos': earned, 'trofeus_total': total, 'percentual': round(earned * 100 / total, 1) if total else 0, 'platinado': total > 0 and earned == total,
                          'trofeus_fonte': row['trofeus_fonte'], 'trofeus_consultado_em': row['trofeus_consultado_em'],
                          'fonte': row['fonte_externa'] if row['fonte_externa'] in trophies.SOURCES and row['id_externo'] else ''})
        linked = [source for source, status_ in trophies.all_status(db.directory, user_id).items() if status_['configurada']]
        return {'itens': items, 'fontes_vinculadas': linked,
                'totais': {'jogos': len(items), 'com_trofeus': sum(1 for i in items if i['trofeus_total']), 'platinados': sum(1 for i in items if i['platinado']),
                           'obtidos': sum(i['trofeus_obtidos'] for i in items), 'total': sum(i['trofeus_total'] for i in items), 'ligados': sum(1 for i in items if i['fonte'])}}

    # Níveis e ranking (PlayStation digitada, Steam classificada). A permissão exigida está em accounts.required_permission.
    def steam_account_of(profile_id: int) -> str:
        return trophies.linked_account(db.directory, 'steam', profile_id)

    @app.get('/api/trofeus/ranking')
    def trophy_ranking(user_id: User, lado: Literal['psn', 'steam'] = 'psn'):
        with db.connection() as conn:
            steam = None
            if lado == 'steam':
                account = steam_account_of(user_id)
                person = conn.execute('SELECT papel,permissoes FROM usuarios WHERE id=?', (user_id,)).fetchone()
                steam = {'vinculada': bool(account), 'pode_sincronizar': accounts.permissions(person)['importar'],
                         'pendentes': rankings.steam_pending(conn, user_id, account)}
            return {'lado': lado, 'meu': rankings.my_card(conn, user_id, lado, steam_account_of),
                    'itens': rankings.board(conn, lado, user_id, steam_account_of),
                    'meus_totais': rankings.psn_totals(conn, user_id) if lado == 'psn' else None, 'steam': steam}

    @app.put('/api/trofeus/psn')
    def save_psn_totals(model: PsnTotals, user_id: User):
        """Grava só os totais do perfil da sessão. Nada é consultado na PlayStation."""
        stamp = datetime.now(timezone.utc).isoformat(timespec='seconds')
        with db.connection() as conn:
            rankings.save_psn(conn, user_id, model.model_dump(), stamp)
            return rankings.my_card(conn, user_id, 'psn', steam_account_of)

    @app.get('/api/trofeus/ranking/{profile_id}/avatar')
    def ranking_avatar(profile_id: int, user_id: User):
        """Só a miniatura do avatar atual de quem aparece no ranking; as demais imagens continuam privadas."""
        with db.connection() as conn:
            image_id = rankings.ranked_avatar(conn, profile_id, steam_account_of)
        path = db.directory / 'images' / f'{image_id}.thumb.webp'
        if not image_id or not path.is_file():
            raise HTTPException(404, 'Foto não disponível.')
        return FileResponse(path, media_type='image/webp')

    @app.get('/api/trofeus/jogo/{game_id}')
    def trophy_list(game_id: int, user_id: User):
        """Visualizador: cada conquista do jogo (nome, descrição, ícone, obtida e quando, raridade) pela conta vinculada do perfil.

        A contagem que a fonte devolve é gravada no jogo, como na sincronização; esquema e raridade ficam em cache por uma hora.
        """
        with db.connection() as conn:
            game = game_result(owned(conn, 'jogos', game_id, user_id))
        source = game['fonte_externa']
        if source not in trophies.SOURCES or not game['id_externo']:
            raise HTTPException(409, 'Este jogo não está ligado à Steam nem ao RetroAchievements. No editor, escolha o resultado da Steam, ou importe o jogo pela conta vinculada.')
        config = trophy_config_or_409(source, user_id)
        if not trophy_view_throttle.allow(user_id):
            raise HTTPException(429, 'Muitas consultas de troféus seguidas. Aguarde alguns minutos.', headers={'Retry-After': '300'})
        try:
            result = trophies.achievement_list(source, config, game['id_externo'], cache=achievements_cache)
        except trophies.SourceError as exc:
            if source == 'steam' and exc.sem_conquistas_certo:  # a resposta também verifica o jogo para o nível
                with db.connection() as conn:
                    rankings.record_steam(conn, user_id, game_id, game['id_externo'], config['identificacao'], {'ouro': 0, 'prata': 0, 'bronze': 0}, 0, None,
                                          datetime.now(timezone.utc).isoformat(timespec='seconds'))
            raise HTTPException(409, str(exc)) from exc
        with db.connection() as conn:
            stamp = trophies.record_counts(conn, user_id, game_id, source, result['obtidos'], result['total'], result['escopo'])
            if source == 'steam' and result['classificacao'] is not None:
                rankings.record_steam(conn, user_id, game_id, game['id_externo'], config['identificacao'], result['classificacao'], result['total'], None, stamp)
        return {'jogo': {'id': game['id'], 'nome': game['nome'], 'plataforma': game['plataforma'], 'fonte': source, 'titulo_fonte': result['titulo']},
                'itens': result['itens'], 'obtidos': result['obtidos'], 'total': result['total'], 'consultado_em': stamp}

    @app.post('/api/trofeus/sincronizar')
    def trophy_sync(model: TrophySyncInput, user_id: User):
        """Atualiza obtidos/total dos jogos ligados a fontes vinculadas; falhas são relatadas por jogo e nunca zeram valores."""
        trophy_allow(user_id)
        configs = trophies.all_configs(db.directory, user_id)
        if not configs:
            raise HTTPException(409, 'Nenhuma fonte de troféus vinculada a este perfil. Vincule a Steam ou o RetroAchievements em Conta e preferências.')
        with db.connection() as conn:
            if model.jogo_id:
                owned(conn, 'jogos', model.jogo_id, user_id)
            return trophies.sync(conn, user_id, configs, model.jogo_id, cache=achievements_cache)

    @app.get('/api/imagens/{image_id}')
    def image(image_id: str, user_id: User, miniatura: bool = False):
        with db.connection() as conn:
            owned(conn, 'imagens', image_id, user_id)
        path = db.directory / 'images' / f'{image_id}{".thumb" if miniatura else ""}.webp'
        if not path.is_file():
            raise HTTPException(404, 'Imagem ausente do armazenamento.')
        return FileResponse(path, media_type='image/webp')

    @app.get('/api/perfis/{profile_id}/avatar')
    def public_avatar(profile_id: int, request: Request):
        # Only the selected thumbnail is public, for the local profile chooser.
        if not from_this_computer(request):
            raise HTTPException(404, 'Perfil sem avatar.')
        with db.connection() as conn:
            profile = conn.execute("SELECT avatar_id FROM usuarios WHERE id=? AND situacao='ativo'", (profile_id,)).fetchone()
        if not profile or not profile['avatar_id']:
            raise HTTPException(404, 'Perfil sem avatar.')
        path = db.directory / 'images' / f'{profile["avatar_id"]}.thumb.webp'
        if not path.is_file():
            raise HTTPException(404, 'Avatar ausente do armazenamento.')
        return FileResponse(path, media_type='image/webp')

    return app
