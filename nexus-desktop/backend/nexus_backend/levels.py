"""Regras dos níveis de troféu, sem banco e sem rede.

Pontos por tipo e custo de cada nível seguem a escala usada na PlayStation (conferida em 28/11/2026 em dois perfis
públicos do PSXTrophies, até o nível 611 e no teto; custos acima disso e nomes das demais faixas vêm de conhecimento
geral). A classificação das conquistas da Steam pela raridade é uma regra do Nexus, não da Steam.
"""
TYPES = ('platina', 'ouro', 'prata', 'bronze')
POINTS = {'platina': 300, 'ouro': 90, 'prata': 30, 'bronze': 15}
MAX_LEVEL = 999
GOLD_UP_TO, SILVER_UP_TO = 10.0, 30.0  # porcentagem de jogadores que têm a conquista
# (primeiro nível da faixa, pontos para passar de um nível ao seguinte dentro dela)
COSTS = ((900, 3600), (800, 3150), (700, 2700), (600, 2250), (500, 1800), (400, 1350), (300, 900), (200, 450), (100, 90), (1, 60))
TIERS = ((999, 'Platina'), (800, 'Ouro 3'), (700, 'Ouro 2'), (600, 'Ouro 1'), (500, 'Prata 3'), (400, 'Prata 2'), (300, 'Prata 1'),
         (200, 'Bronze 3'), (100, 'Bronze 2'), (1, 'Bronze 1'))


def points(counts: dict) -> int:
    return sum(counts.get(kind, 0) * value for kind, value in POINTS.items())


def tier_name(level: int) -> str:
    return next(name for first, name in TIERS if level >= first)


def _cost(level: int) -> int:
    return next(cost for first, cost in COSTS if level >= first)


def level_for(total: int) -> dict:
    """Nível, faixa, pontos já ganhos dentro do nível e quanto o nível pede (0 no teto)."""
    level, left = 1, max(0, total)
    while level < MAX_LEVEL and left >= _cost(level):
        left -= _cost(level)
        level += 1
    ceiling = level == MAX_LEVEL
    return {'nivel': level, 'faixa': tier_name(level), 'no_nivel': 0 if ceiling else left, 'proximo': 0 if ceiling else _cost(level)}


def rarity_type(percent: float | None) -> str:
    if percent is not None:
        if percent <= GOLD_UP_TO:
            return 'ouro'
        if percent <= SILVER_UP_TO:
            return 'prata'
    return 'bronze'


def classify(earned: list[str], rarity: dict) -> dict:
    """Quantas das conquistas obtidas caem em cada tipo; sem porcentagem, a conquista é bronze."""
    counts = {'ouro': 0, 'prata': 0, 'bronze': 0}
    for name in earned:
        counts[rarity_type(rarity.get(name))] += 1
    return counts


def public_name(name: str) -> str:
    """O cadastro aceita "@" no nome; no ranking, um nome assim mostra só o que vem antes."""
    return (name.split('@')[0].strip() or 'Perfil') if '@' in name else name
