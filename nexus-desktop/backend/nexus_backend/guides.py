"""Guia de cada jogo: resumo, introdução, etapas, dicas por conquista, lista própria e colecionáveis, escritos pelo perfil.

É um documento JSON por jogo (tabela `guias`), num formato fechado e com limites. A `versao` impede que um aparelho apague o
que outro escreveu: só grava quem partiu da versão atual. Nada aqui busca, copia ou carrega conteúdo de outros sites; o
link salvo é só um endereço que a pessoa abre no navegador.
"""
import json
from typing import Annotated, Literal
from urllib.parse import urlsplit

from pydantic import Field, field_validator, model_validator

from . import videos
from .models import Model

MAX_BYTES = 500_000
CONFLICT = 'O guia mudou em outro aparelho. Recarregue antes de salvar.'

Id = Annotated[str, Field(min_length=1, max_length=120)]
Origin = Annotated[str, Field(min_length=1, max_length=140)]  # `propria` ou `fonte:id_externo`
Name = Annotated[str, Field(max_length=150)]


class GuiaResumo(Model):
    dificuldade: int | None = Field(default=None, ge=1, le=10)
    horas: int | None = Field(default=None, ge=0, le=10000)
    jogadas: int | None = Field(default=None, ge=1, le=100)
    perdiveis: str = Field(default='', max_length=2000)
    dificuldade_afeta: Literal['', 'sim', 'nao'] = ''
    dificuldade_nota: str = Field(default='', max_length=500)
    defeitos: str = Field(default='', max_length=2000)


class GuiaRef(Model):
    """Uma conquista citada pelo guia. O nome fica guardado para a tela não depender de consultar a fonte."""
    origem: Origin
    id: Id
    nome: Name = ''


class GuiaEtapa(Model):
    id: Id
    titulo: str = Field(default='', max_length=120)
    texto: str = Field(default='', max_length=5000)
    trofeus: list[GuiaRef] = Field(default_factory=list, max_length=200)
    feita: bool = False


class GuiaDica(GuiaRef):
    dica: str = Field(default='', max_length=2000)
    perdivel: bool = False


class GuiaItem(Model):
    """Troféu da lista própria. Não altera a contagem do jogo, os níveis nem o ranking."""
    id: Id
    nome: str = Field(min_length=1, max_length=150)
    descricao: str = Field(default='', max_length=500)
    obtida: bool = False
    perdivel: bool = False
    dica: str = Field(default='', max_length=2000)


class GuiaColetavel(Model):
    id: Id
    grupo: str = Field(default='', max_length=80)
    nome: str = Field(min_length=1, max_length=120)
    onde: str = Field(default='', max_length=500)
    pego: bool = False


class GuiaVideo(Model):
    """Só o código do vídeo e uma anotação: título, canal e capa são pedidos ao YouTube na hora."""
    tipo: Literal['video', 'playlist']
    id: str = Field(max_length=64)
    nota: str = Field(default='', max_length=120)

    @model_validator(mode='after')
    def known_id(self):
        if not videos.valid_id(self.tipo, self.id):
            raise ValueError('Endereço de vídeo ou playlist inválido.')
        return self


class Guia(Model):
    lista: Literal['', 'fonte', 'propria'] = ''
    videos: list[GuiaVideo] = Field(default_factory=list, max_length=20)
    resumo: GuiaResumo = Field(default_factory=GuiaResumo)
    introducao: str = Field(default='', max_length=5000)
    link: str = Field(default='', max_length=500)
    etapas: list[GuiaEtapa] = Field(default_factory=list, max_length=40)
    dicas: list[GuiaDica] = Field(default_factory=list, max_length=600)
    propria: list[GuiaItem] = Field(default_factory=list, max_length=300)
    coletaveis: list[GuiaColetavel] = Field(default_factory=list, max_length=1000)

    @field_validator('link')
    @classmethod
    def plain_https(cls, value: str) -> str:
        value = value.strip()
        if not value:
            return ''
        refused = ValueError('O link do guia precisa ser um endereço que comece com https://.')
        if any(char.isspace() or ord(char) < 32 for char in value):
            raise refused
        try:
            parts = urlsplit(value)
            host = parts.hostname
        except ValueError as exc:
            raise refused from exc
        if parts.scheme != 'https' or not host or parts.username is not None or parts.password is not None:
            raise refused
        return value

    @model_validator(mode='after')
    def unique_and_small(self):
        for label, keys in (('etapas', [step.id for step in self.etapas]), ('dicas', [(tip.origem, tip.id) for tip in self.dicas]),
                            ('lista própria', [item.id for item in self.propria]), ('colecionáveis', [item.id for item in self.coletaveis]),
                            ('vídeos', [(item.tipo, item.id) for item in self.videos])):
            if len(set(keys)) != len(keys):
                raise ValueError(f'Há itens repetidos em {label}.')
        if len(json.dumps(self.model_dump(), ensure_ascii=False).encode()) > MAX_BYTES:
            raise ValueError('O guia ficou grande demais. Reduza alguns textos.')
        return self


class GuiaSave(Model):
    versao: int = Field(ge=0)
    guia: Guia


def read(conn, game_id: int) -> dict:
    """Guia do jogo; sem registro, um guia vazio na versão 0. O dono do jogo é conferido por quem chama."""
    row = conn.execute('SELECT conteudo,versao,atualizado FROM guias WHERE jogo_id=?', (game_id,)).fetchone()
    if row is None:
        return {'versao': 0, 'guia': Guia().model_dump(), 'atualizado': None}
    return {'versao': row['versao'], 'guia': Guia.model_validate_json(row['conteudo']).model_dump(), 'atualizado': row['atualizado']}


def save(conn, game_id: int, change: GuiaSave) -> dict | None:
    """Grava se a versão lida ainda é a atual; senão devolve None e nada muda. Chamar dentro de uma transação de escrita."""
    row = conn.execute('SELECT versao FROM guias WHERE jogo_id=?', (game_id,)).fetchone()
    if change.versao != (row['versao'] if row else 0):
        return None
    conn.execute("INSERT INTO guias(jogo_id,conteudo,versao,atualizado) VALUES(?,?,?,strftime('%Y-%m-%dT%H:%M:%SZ','now')) "
                 'ON CONFLICT(jogo_id) DO UPDATE SET conteudo=excluded.conteudo, versao=excluded.versao, atualizado=excluded.atualizado',
                 (game_id, json.dumps(change.guia.model_dump(), ensure_ascii=False), change.versao + 1))
    return read(conn, game_id)
