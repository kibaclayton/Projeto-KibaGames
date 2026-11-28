"""Gravação e leitura dos níveis de troféu: totais digitados da PlayStation, classificação dos jogos da Steam e ranking.

PlayStation e Steam nunca se somam. `account_of(perfil)` devolve a conta Steam ligada ao perfil agora (vazio sem
ligação): com outra conta ligada, o que foi lido da anterior não conta.
"""
from . import accounts, levels
from .database import normalize

SIDES = ('psn', 'steam')
# Um jogo só conta enquanto está na biblioteca e continua ligado ao mesmo jogo da Steam. Parâmetros: perfil, conta, conta.
VALID_STEAM = ("FROM trofeus_steam s JOIN jogos j ON j.id=s.jogo_id AND j.usuario_id=s.usuario_id AND j.fonte_externa='steam' AND j.id_externo=s.app_id "
               "WHERE s.usuario_id=? AND (?='' OR s.conta=?)")


def card(counts: dict) -> dict:
    """O cartão do nível: nível, faixa, progresso, pontos e a quantidade de cada tipo."""
    earned = {kind: counts.get(kind, 0) for kind in levels.TYPES}
    total_points = levels.points(earned)
    return {**levels.level_for(total_points), 'pontos': total_points, **earned, 'total': sum(earned.values())}


def save_psn(conn, user_id: int, counts: dict, stamp: str):
    """Guarda os quatro totais digitados; os quatro em zero apagam o registro."""
    if not any(counts[kind] for kind in levels.TYPES):
        conn.execute('DELETE FROM trofeus_psn WHERE usuario_id=?', (user_id,))
        return
    conn.execute('INSERT INTO trofeus_psn(usuario_id,platina,ouro,prata,bronze,atualizado) VALUES(?,?,?,?,?,?) '
                 'ON CONFLICT(usuario_id) DO UPDATE SET platina=excluded.platina, ouro=excluded.ouro, prata=excluded.prata, '
                 'bronze=excluded.bronze, atualizado=excluded.atualizado', (user_id, *(counts[kind] for kind in levels.TYPES), stamp))


def psn_totals(conn, user_id: int) -> dict | None:
    row = conn.execute('SELECT platina,ouro,prata,bronze,atualizado FROM trofeus_psn WHERE usuario_id=?', (user_id,)).fetchone()
    return dict(row) if row else None


def steam_stats(conn, user_id: int, account: str) -> dict:
    """Soma dos jogos que contam, cada jogo da Steam uma vez (vale a classificação mais recente)."""
    latest, played = {}, {}
    for row in conn.execute(f'SELECT s.* {VALID_STEAM} ORDER BY s.atualizado, s.jogo_id', (user_id, account, account)):
        latest[row['app_id']] = row
        if row['minutos'] is not None:  # um cadastro repetido ainda sem tempo não apaga o tempo já conhecido
            played[row['app_id']] = row['minutos']
    stats = {kind: 0 for kind in levels.TYPES}
    earned_sum = possible_sum = 0
    updated = ''
    for row in latest.values():
        earned = row['ouro'] + row['prata'] + row['bronze']
        for kind in ('ouro', 'prata', 'bronze'):
            stats[kind] += row[kind]
        stats['platina'] += int(row['total'] > 0 and earned == row['total'])
        if earned:
            earned_sum += earned
            possible_sum += row['total']
        updated = max(updated, row['atualizado'])
    return {**stats, 'completude': round(earned_sum * 100 / possible_sum, 1) if possible_sum else 0.0, 'minutos': sum(played.values()), 'atualizado': updated}


def steam_pending(conn, user_id: int, account: str) -> int:
    """Jogos da Steam na biblioteca que ainda não têm nenhuma resposta gravada."""
    return conn.execute(
        "SELECT count(DISTINCT id_externo) FROM jogos WHERE usuario_id=? AND fonte_externa='steam' AND id_externo<>'' "
        f'AND id_externo NOT IN (SELECT s.app_id {VALID_STEAM})', (user_id, user_id, account, account)).fetchone()[0]


def my_card(conn, user_id: int, side: str, account_of) -> dict:
    if side == 'psn':
        return card(psn_totals(conn, user_id) or {})
    return card(steam_stats(conn, user_id, account_of(user_id)))


def board(conn, side: str, viewer_id: int, account_of) -> list[dict]:
    """O ranking de um lado: perfis ativos, com a permissão de troféus e com algo a mostrar."""
    entries = []
    people = conn.execute("SELECT id,nome,avatar_id,papel,permissoes FROM usuarios WHERE situacao='ativo'").fetchall()
    for person in people:
        if not accounts.permissions(person)['trofeus']:
            continue
        extra = {}
        if side == 'psn':
            counts = psn_totals(conn, person['id'])
            if counts is None:
                continue
        else:
            counts = steam_stats(conn, person['id'], account_of(person['id']))
            if not levels.points(counts):
                continue
            extra = {'completude': counts['completude'], 'minutos': counts['minutos']}
        entries.append({'id': person['id'], 'nome': levels.public_name(person['nome']), 'tem_avatar': person['avatar_id'] is not None,
                        'eu': person['id'] == viewer_id, 'atualizado': counts['atualizado'], **card(counts), **extra})
    entries.sort(key=lambda e: (-e['pontos'], -e['platina'], -e['ouro'], -e['prata'], normalize(e['nome']), e['id']))
    return [{'posicao': position, **entry} for position, entry in enumerate(entries, 1)]


def ranked_avatar(conn, profile_id: int, account_of) -> str | None:
    """O avatar de quem aparece em algum dos dois rankings; de mais ninguém."""
    if not any(entry['id'] == profile_id for side in SIDES for entry in board(conn, side, 0, account_of)):
        return None
    return conn.execute('SELECT avatar_id FROM usuarios WHERE id=?', (profile_id,)).fetchone()[0]


def record_steam(conn, user_id: int, game_id: int, app_id: str, account: str, counts: dict, total: int, minutes: int | None, stamp: str):
    """Grava a classificação de um jogo. Duas contas da Steam nunca se misturam: as de outra conta do perfil saem.

    `minutes=None` significa que o tempo não veio: vale o que já estava guardado. Um jogo apagado enquanto a Steam era
    consultada é ignorado, sem derrubar a gravação dos outros.
    """
    if not conn.execute('SELECT 1 FROM jogos WHERE id=? AND usuario_id=?', (game_id, user_id)).fetchone():
        return
    conn.execute('DELETE FROM trofeus_steam WHERE usuario_id=? AND conta<>?', (user_id, account))
    conn.execute(
        'INSERT INTO trofeus_steam(jogo_id,usuario_id,app_id,conta,ouro,prata,bronze,total,minutos,atualizado) VALUES(?,?,?,?,?,?,?,?,?,?) '
        'ON CONFLICT(jogo_id) DO UPDATE SET usuario_id=excluded.usuario_id, app_id=excluded.app_id, conta=excluded.conta, ouro=excluded.ouro, '
        'prata=excluded.prata, bronze=excluded.bronze, total=excluded.total, atualizado=excluded.atualizado, '
        'minutos=CASE WHEN excluded.minutos IS NOT NULL THEN excluded.minutos WHEN trofeus_steam.app_id=excluded.app_id THEN trofeus_steam.minutos END',
        (game_id, user_id, app_id, account, counts['ouro'], counts['prata'], counts['bronze'], total, minutes, stamp))
