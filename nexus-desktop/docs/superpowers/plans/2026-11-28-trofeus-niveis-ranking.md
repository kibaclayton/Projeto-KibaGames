# Troféus com níveis e ranking: plano de construção

**Goal:** níveis e ranking separados para PlayStation (quatro totais digitados) e Steam (classificação por raridade) na página Troféus.

**Architecture:** regras puras em `levels.py`, consultas e gravações em `rankings.py`, leitura da Steam em `trophies.py`, esquema v9. A tela só exibe o que o serviço calcula.

**Tech Stack:** FastAPI, SQLite, React + TypeScript, pytest, `node --test`.

**Spec:** `docs/superpowers/specs/2026-11-28-trofeus-niveis-ranking-design.md`

**Execução:** nativa (nesta sessão), em `work/trofeus-wt` (branch `trofeus-niveis`, base `b8e256a`). Sem commit, push ou instalação sem OK.

## Global Constraints

- Pontos: platina 300, ouro 90, prata 30, bronze 15. Níveis 1 a 999 e faixas conforme a spec.
- Ouro: raridade arredondada a 1 casa `<= 10.0`; prata `<= 30.0`; bronze acima ou ausente.
- Falha de raridade nunca rebaixa e nunca entra no cache. Nada de senha, chave ou token da PlayStation.
- Rotas novas exigem `trofeus`, declaradas em `accounts.required_permission`.
- Não muda "Entrar pela Steam" nem o campo `minutos_jogados`.

## Review Focus

1. Conta Steam privada ou chave recusada: um pedido só, nada de pedido de horas, classificações intactas (T2).
2. Raridade falha numa sincronização depois de outra boa: nível igual (T2).
3. Jogo apagado ou religado a outro appid: sai do nível (T3).
4. Totais da PlayStation vazios, negativos, fracionários ou enormes: recusados com 422 (T3).
5. Perfil sem nenhum dado abre a página: cartão no nível 1, ranking vazio com explicação (T3, T4).

---

### T1: regras puras e esquema v9

**Files:** criar `backend/nexus_backend/levels.py`, `backend/tests/test_levels.py`; mudar `database.py`; ajustar testes que fixam o esquema 8.

**Produces:** `points(counts: dict) -> int`; `level_for(points: int) -> dict(nivel, faixa, no_nivel, proximo)` (999: `proximo=0`); `rarity_type(percent: float | None) -> str`; `classify(earned: list[str], rarity: dict) -> dict(ouro, prata, bronze)`; `public_name(name: str) -> str`. Tabelas `trofeus_psn(usuario_id PK, platina, ouro, prata, bronze, atualizado)` e `trofeus_steam(jogo_id PK FK jogos CASCADE, usuario_id FK CASCADE, app_id, conta, ouro, prata, bronze, total, minutos NULL, atualizado)`.

- [ ] Testes: 0 → nível 1; 491340 → 611 "Ouro 1"; 12895095 → 999 "Platina", `proximo` 0; bordas 5939/5940 (99 → 100); 10.0 ouro, 10.1 e 30.0 prata, 30.1 e None bronze; `public_name('a@b.com') == 'a'`; v8 migra para v9 sem perder dados.
- [ ] Ver falhar; implementar; ver passar.

### T2: leitura da Steam e gravação da classificação

**Files:** mudar `trophies.py`; criar `rankings.py`, `backend/tests/test_steam_levels.py`; completar as respostas simuladas em `test_trophies.py`.

**Produces:** `trophies.steam_state(config, app_id, fetch) -> dict(obtidos, total, escopo, conquistadas)`; `SourceError.sem_conquistas_certo: bool`; `trophies.steam_rarity(app_id, fetch, cache) -> dict | None`; `trophies.steam_playtime(config, fetch) -> dict[str, int] | None`; `trophies.linked_account(data_dir, source, user_id) -> str`; `rankings.record_steam(conn, user_id, game_id, app_id, account, counts, total, minutes, stamp)` (apaga outras contas do perfil; `minutes=None` mantém); `sync(..., cache=None)` devolve também `sem_classificacao: int`.

- [ ] Testes: classifica com raridade; zero obtidas grava zeros sem pedir raridade; HTTP 400 grava total 0; falha de raridade mantém a anterior, conta em `sem_classificacao` e a tentativa seguinte pede de novo; um único pedido de horas, sem tocar `minutos_jogados`, falha mantém o valor; 403 faz um pedido só; troca de conta apaga as antigas; visualizador classifica e, sem raridade, não grava.
- [ ] Ver falhar; implementar; ver passar com os testes antigos de troféus.

### T3: ranking, rotas e permissões

**Files:** mudar `rankings.py`, `api.py`, `models.py`, `accounts.py`; criar `backend/tests/test_ranking.py`.

**Produces:** `GET /api/trofeus/ranking?lado=psn|steam` → `{lado, meu: Card, itens: [Linha], steam: {vinculada, pode_sincronizar, pendentes} | null, meus_totais | null}`; `PUT /api/trofeus/psn` (`PsnTotals`: quatro inteiros estritos 0..1000000; zeros apagam) → `Card`; `GET /api/trofeus/ranking/{id}/avatar`. `Card = {nivel, faixa, pontos, no_nivel, proximo, platina, ouro, prata, bronze, total}`; `Linha = Card + {posicao, id, nome, tem_avatar, eu, atualizado} + (steam) {completude, minutos}`.

- [ ] Testes: ordem e desempates; só ativos com permissão e com dados (Steam: pontos > 0); sem e-mail e nome com "@" cortado; sem login 401; sem `trofeus` 403 nas três rotas; com `trofeus` e sem `importar` passa nas três e `pode_sincronizar` falso; avatar só de quem está no ranking; de outro aparelho com login funciona; apagar ou religar jogo tira do nível; appid repetido conta uma vez; conta ligada diferente não conta; valores inválidos 422; perfil sem dados: nível 1 e lista vazia.
- [ ] Ver falhar; implementar; ver passar.

### T4: tela

**Files:** criar `src/features/library/TrophyLevels.tsx`, `src/features/library/levelFormat.ts`, `tests/levelFormat.test.mjs`; mudar `TrophyHub.tsx`, `services/api.ts`, `syncSummary.ts`, `styles.css`.

**Produces:** `levelPercent(card)`, `playHours(minutes)`, `parseTotals(fields) -> counts | string (erro)`.

- [ ] Testes: barra 0..100 e 100 no 999; horas; campos vazio, negativo, com vírgula e acima do limite dão mensagem; resumo da sincronização cita jogos sem classificação.
- [ ] Ver falhar; implementar abas, cartão, formulário, ranking (cartões no celular) e o título "Sua biblioteca"; `tsc` e build.

### T5: verificação e entrega

- [ ] Suíte completa, front, `tsc`, build. Navegador com biblioteca sintética em desktop e 375 px.
- [ ] Revisão independente do diff (execução nativa).
- [ ] Registrar em `ATUALIZACAO-0.3.md`. Juntar na pasta comum só com as outras sessões paradas, por patch de três vias contra a base, e rodar tudo de novo. Pedir OK antes de instalar (com backup) e de enviar ao GitHub.
