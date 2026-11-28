"""Vídeos da aba Guia: busca no YouTube (YouTube Data API v3) e dados de um vídeo pelo endereço público de incorporação.

A chave é uma só, do administrador, num arquivo local (`youtube-chave.json`): nunca volta ao navegador, nunca vai para
logs e fica fora do backup e do Git. O guia guarda apenas o tipo, o código do vídeo e uma anotação; título, canal e capa
são pedidos na hora e ficam só em memória, porque as regras do YouTube limitam o armazenamento desses dados.
"""
import html
import http.client
import json
import logging
import re
from pathlib import Path
from urllib.parse import urlencode, urlsplit

from pydantic import Field, field_validator

from .images import fetch as http_fetch
from .models import Model

KEY_FILE = 'youtube-chave.json'
KEY_FORMAT = re.compile(r'[A-Za-z0-9_.\-]{20,100}')
ID_FORMATS = {'video': re.compile(r'[A-Za-z0-9_-]{11}'), 'playlist': re.compile(r'[A-Za-z0-9_-]{12,64}')}
API_HOSTS = {'www.googleapis.com'}
EMBED_HOSTS = {'www.youtube.com'}
IMAGE_HOSTS = {'i.ytimg.com'}
MAX_JSON_BYTES = 1024 * 1024
TIMEOUT = 12
CACHE_SECONDS = 6 * 60 * 60
REFUSED = ('O Google recusou a consulta: o limite gratuito de hoje pode ter acabado (ele renova de madrugada) ou a chave do YouTube não vale. '
           'O administrador pode conferir a chave em Ajustes.')
log = logging.getLogger('nexus.videos')


class VideoError(ValueError):
    """`codigo`: recusada (chave ou limite) ou indisponivel."""
    def __init__(self, codigo: str, message: str):
        super().__init__(message)
        self.codigo = codigo


class YoutubeKeyInput(Model):
    api_key: str = Field(min_length=8, max_length=120)


class VideoSearchInput(Model):
    jogo_id: int = Field(gt=0)
    texto: str = Field(min_length=1, max_length=100)

    @field_validator('texto')
    @classmethod
    def not_blank(cls, value: str) -> str:
        value = ' '.join(value.split())
        if not value:
            raise ValueError('Escreva o que procurar.')
        return value


def valid_id(kind: str, video_id: str) -> bool:
    return kind in ID_FORMATS and isinstance(video_id, str) and bool(ID_FORMATS[kind].fullmatch(video_id))


# --- Chave local -----------------------------------------------------------------------------------------------------

def load_key(data_dir: Path) -> str | None:
    try:
        data = json.loads((Path(data_dir) / KEY_FILE).read_text(encoding='utf-8-sig'))
    except (ValueError, OSError):
        return None
    key = data.get('api_key') if isinstance(data, dict) else None
    return key if isinstance(key, str) and KEY_FORMAT.fullmatch(key) else None


def validate_key(api_key: str) -> str:
    api_key = api_key.strip()
    if not KEY_FORMAT.fullmatch(api_key):
        raise ValueError('A chave do YouTube não tem espaços e tem pelo menos 20 caracteres. Copie a chave inteira do Google Cloud.')
    return api_key


def save_key(data_dir: Path, api_key: str) -> None:
    (Path(data_dir) / KEY_FILE).write_text(json.dumps({'api_key': api_key}), encoding='utf-8')
    log.info('Chave do YouTube guardada neste computador.')


def remove_key(data_dir: Path) -> None:
    (Path(data_dir) / KEY_FILE).unlink(missing_ok=True)
    log.info('Chave do YouTube apagada deste computador.')


# --- Consultas -------------------------------------------------------------------------------------------------------

def _json(url: str, hosts: set[str], fetch=None) -> dict:
    """Erros viram mensagens fixas: o endereço da busca carrega a chave e nunca sai daqui."""
    try:
        _, data = (fetch or http_fetch)(url, 'application/json', ('application/json', 'text/json'), MAX_JSON_BYTES, hosts, TIMEOUT)
        value = json.loads(data)
    except ValueError as exc:
        status = re.search(r'HTTP ([0-9]{3})', str(exc))
        if status and status.group(1) in ('400', '401', '403', '429'):
            raise VideoError('recusada', REFUSED) from None
        raise VideoError('indisponivel', 'O YouTube não respondeu como esperado. Tente de novo mais tarde.') from None
    except (OSError, http.client.HTTPException):
        raise VideoError('indisponivel', 'Não foi possível falar com o YouTube. Confira a conexão e tente de novo.') from None
    return value if isinstance(value, dict) else {}


def _image(url) -> str | None:
    if not isinstance(url, str):
        return None
    parts = urlsplit(url)
    return url if parts.scheme == 'https' and parts.hostname in IMAGE_HOSTS and not parts.username else None


def _text(value, limit: int = 200) -> str:
    return html.unescape(value)[:limit] if isinstance(value, str) else ''


def check_key(api_key: str, fetch=None) -> None:
    """A consulta mais barata da API: uma chave que não vale é recusada."""
    _json('https://www.googleapis.com/youtube/v3/videos?' + urlencode({'part': 'id', 'id': 'jNQXAC9IVRw', 'key': api_key}), API_HOSTS, fetch)


def search(api_key: str, text: str, fetch=None) -> list[dict]:
    """Até 10 vídeos e playlists, em modo restrito, em formato fechado."""
    url = 'https://www.googleapis.com/youtube/v3/search?' + urlencode({'part': 'snippet', 'q': text, 'type': 'video,playlist', 'maxResults': 10,
                                                                       'relevanceLanguage': 'pt', 'regionCode': 'BR', 'safeSearch': 'strict', 'key': api_key})
    items = []
    for row in _json(url, API_HOSTS, fetch).get('items') or []:
        identity = row.get('id') if isinstance(row, dict) and isinstance(row.get('id'), dict) else {}
        kind = {'youtube#video': 'video', 'youtube#playlist': 'playlist'}.get(identity.get('kind'))
        video_id = identity.get('videoId' if kind == 'video' else 'playlistId')
        if not kind or not valid_id(kind, video_id):
            continue
        snippet = row.get('snippet') if isinstance(row.get('snippet'), dict) else {}
        thumbnail = ((snippet.get('thumbnails') or {}).get('medium') or {}).get('url')
        items.append({'tipo': kind, 'id': video_id, 'titulo': _text(snippet.get('title')), 'canal': _text(snippet.get('channelTitle'), 120), 'capa': _image(thumbnail)})
    return items


def details(kind: str, video_id: str, fetch=None) -> dict:
    """Título, canal e capa pelo oEmbed público (sem chave e sem gastar o limite da API)."""
    page = f'https://www.youtube.com/watch?v={video_id}' if kind == 'video' else f'https://www.youtube.com/playlist?list={video_id}'
    value = _json('https://www.youtube.com/oembed?' + urlencode({'format': 'json', 'url': page}), EMBED_HOSTS, fetch)
    return {'titulo': _text(value.get('title')), 'canal': _text(value.get('author_name'), 120), 'capa': _image(value.get('thumbnail_url'))}
