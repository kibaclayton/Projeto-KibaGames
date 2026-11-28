"""Pontos, nível, faixa, classificação pela raridade e a migração que cria as tabelas dos níveis."""
from contextlib import closing
import sqlite3

import pytest

from nexus_backend import levels
from nexus_backend.database import MIGRATIONS, SCHEMA, SCHEMA_VERSION, Database

# Dois casos conferidos em perfis públicos do PSXTrophies em 28/11/2026 (sem os nomes).
GOLD_ONE = {'platina': 310, 'ouro': 1404, 'prata': 3676, 'bronze': 10780}
MAXED = {'platina': 9654, 'ouro': 72874, 'prata': 50455, 'bronze': 128439}


def test_points_and_level_match_the_checked_profiles():
    assert levels.points(GOLD_ONE) == 491340
    card = levels.level_for(491340)
    assert (card['nivel'], card['faixa']) == (611, 'Ouro 1')
    assert levels.points(MAXED) == 12895095
    assert levels.level_for(12895095) == {'nivel': 999, 'faixa': 'Platina', 'no_nivel': 0, 'proximo': 0}


def test_level_starts_at_one_and_each_band_costs_what_the_table_says():
    assert levels.level_for(0) == {'nivel': 1, 'faixa': 'Bronze 1', 'no_nivel': 0, 'proximo': 60}
    assert levels.level_for(59)['nivel'] == 1 and levels.level_for(60)['nivel'] == 2
    assert levels.level_for(5939) == {'nivel': 99, 'faixa': 'Bronze 1', 'no_nivel': 59, 'proximo': 60}
    assert levels.level_for(5940) == {'nivel': 100, 'faixa': 'Bronze 2', 'no_nivel': 0, 'proximo': 90}
    # início de cada centena, somando os custos da tabela
    starts = {200: 14940, 300: 59940, 400: 149940, 500: 284940, 600: 464940, 700: 689940, 800: 959940, 900: 1274940}
    for level, total in starts.items():
        assert levels.level_for(total)['nivel'] == level and levels.level_for(total - 1)['nivel'] == level - 1, level
    ceiling = 1274940 + 99 * 3600
    assert levels.level_for(ceiling - 1)['nivel'] == 998 and levels.level_for(ceiling)['nivel'] == 999


@pytest.mark.parametrize('level,tier', [(1, 'Bronze 1'), (199, 'Bronze 2'), (200, 'Bronze 3'), (300, 'Prata 1'), (400, 'Prata 2'), (500, 'Prata 3'),
                                        (600, 'Ouro 1'), (700, 'Ouro 2'), (800, 'Ouro 3'), (998, 'Ouro 3'), (999, 'Platina')])
def test_tier_names(level, tier):
    assert levels.tier_name(level) == tier


@pytest.mark.parametrize('percent,kind', [(0.1, 'ouro'), (10.0, 'ouro'), (10.1, 'prata'), (30.0, 'prata'), (30.1, 'bronze'), (None, 'bronze')])
def test_rarity_decides_the_type(percent, kind):
    assert levels.rarity_type(percent) == kind


def test_classification_counts_only_the_earned_ones():
    rarity = {'a': 5.0, 'b': 20.0, 'c': 80.0, 'nunca': 1.0}
    assert levels.classify(['a', 'b', 'c', 'sem-porcentagem'], rarity) == {'ouro': 1, 'prata': 1, 'bronze': 2}
    assert levels.classify([], {}) == {'ouro': 0, 'prata': 0, 'bronze': 0}


def test_a_name_that_is_an_email_loses_the_domain():
    assert levels.public_name('alguem@exemplo.com') == 'alguem'
    assert levels.public_name('Kiba Wolf') == 'Kiba Wolf'
    assert levels.public_name('@exemplo.com') == 'Perfil'


def test_migration_to_schema_9_adds_the_level_tables_and_keeps_the_library(tmp_path):
    with closing(sqlite3.connect(tmp_path / 'nexus.sqlite3')) as conn:
        conn.executescript('BEGIN;' + SCHEMA + 'COMMIT;')
        for version in range(2, 9):
            conn.executescript('BEGIN;' + MIGRATIONS[version] + 'COMMIT;')
        conn.execute("INSERT INTO usuarios(nome,nome_chave,senha_hash) VALUES('Kiba','kiba','x')")
        conn.execute("INSERT INTO jogos(usuario_id,nome,nome_chave,plataforma,trofeus_obtidos,trofeus_total) VALUES(1,'Um','um','PC',2,3)")
        conn.commit()
    db = Database(tmp_path)
    db.initialize()
    with db.connection() as conn:
        assert conn.execute('PRAGMA user_version').fetchone()[0] == SCHEMA_VERSION
        assert tuple(conn.execute('SELECT nome,trofeus_obtidos,trofeus_total FROM jogos').fetchone()) == ('Um', 2, 3)
        conn.execute("INSERT INTO trofeus_psn(usuario_id,platina,ouro,prata,bronze,atualizado) VALUES(1,1,2,3,4,'2026-11-28')")
        conn.execute("INSERT INTO trofeus_steam(jogo_id,usuario_id,app_id,conta,ouro,prata,bronze,total,atualizado) VALUES(1,1,'620','76561198000000001',0,0,1,3,'2026-11-28')")
        conn.execute('DELETE FROM jogos WHERE id=1')
        assert conn.execute('SELECT count(*) FROM trofeus_steam').fetchone()[0] == 0, 'deleting a game deletes its classification'
        assert conn.execute('PRAGMA foreign_key_check').fetchall() == []
