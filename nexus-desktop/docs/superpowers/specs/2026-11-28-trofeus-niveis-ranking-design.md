# Troféus com níveis e ranking (PlayStation e Steam)

Data: 28/11/2026. Estado: **aprovado em 28/11/2026** e construído na cópia separada `work/trofeus-wt`.

## O que se quer e por quê

O dono pediu, na página Troféus, algo no estilo do PSNProfiles e do PSXTrophies: níveis de troféu, ranking e número de conquistas, no mesmo formato, **mantendo o layout do Nexus**.

Pronto é quando cada pessoa vê o próprio nível PlayStation e o próprio nível Steam, a quantidade de troféus de cada tipo e a sua posição entre as pessoas do mesmo Nexus. O nível PlayStation deve bater com o que a pessoa vê na conta dela, desde que os totais digitados estejam atualizados.

## Objetivos

- Duas partes **separadas**, PlayStation e Steam, cada uma com nível, pontos, quantidade por tipo e ranking. Os pontos de uma nunca entram na outra.
- PlayStation: a pessoa digita **quatro totais** (platina, ouro, prata, bronze).
- Steam: automático, pela conta já ligada.
- O visual segue o Nexus, no computador e no celular (375 px de largura).

## Fora desta entrega

- Buscar dados da PlayStation automaticamente, por qualquer caminho. Nenhum campo para senha, chave ou token da PlayStation.
- Posição no ranking de sites externos, pontos PH, ranking regional ou por período.
- Platinas favoritas, troféus raros, recordes por dia, mês e ano.
- RetroAchievements, Xbox e Nintendo nos níveis (continuam na lista de jogos como hoje).
- Selo de tipo em cada conquista no visualizador.

## O que faria isto falhar mesmo funcionando

- Uma falha da Steam transformar ouro em bronze, ou baixar o nível de alguém sem aviso.
- Parecer que o "nível Steam" é um nível oficial. A tela diz que a classificação é calculada pelo Nexus.
- Mudar a ligação da Steam que já funciona (**Entrar pela Steam**).
- Usar logotipos, ícones ou imagens da Sony ou dos dois sites. Os ícones são os do próprio Nexus, coloridos por tipo.

## Abordagens consideradas

**Como contar os tipos**

| Abordagem | Troca | Decisão |
|---|---|---|
| Steam pela raridade + PlayStation digitada | Usa a coleção da Steam; a classificação é uma regra do Nexus | **Escolhida pelo dono** |
| Só troféus de PlayStation | Só números da PSN; as conquistas da Steam não geram nível | Recusada |

**Juntar ou separar:** um nível único misturaria uma regra inventada com números da PSN, e um jogo tido nas duas plataformas contaria duas vezes na mesma nota. **Escolhido pelo dono: separados.**

**Como obter a PlayStation**

| Abordagem | Troca | Decisão |
|---|---|---|
| Digitar quatro totais | Sem chave e sem ferramenta não oficial; atualiza só quando a pessoa digita; não há como conferir | **Escolhida pelo dono** |
| Digitar jogo por jogo | Mais detalhe, muito mais trabalho | Substituída pelos quatro totais |
| Automático com uma segunda conta PlayStation (ferramentas não oficiais) | Traria os troféus sozinho; sem suporte da Sony, pode parar; os termos lidos (EUA) proíbem robôs e permitem suspender a conta; exige guardar uma chave que vale como senha | Não agora. Pode ser reavaliado depois |

## Pontos e nível

Pontos por troféu: **platina 300, ouro 90, prata 30, bronze 15**.

O nível começa em 1, com 0 ponto, e vai até 999. O custo para passar do nível N ao N+1 é:

| Nível atual N | Pontos para o próximo |
|---|---|
| 1 a 99 | 60 |
| 100 a 199 | 90 |
| 200 a 299 | 450 |
| 300 a 399 | 900 |
| 400 a 499 | 1.350 |
| 500 a 599 | 1.800 |
| 600 a 699 | 2.250 |
| 700 a 799 | 2.700 |
| 800 a 899 | 3.150 |
| 900 a 998 | 3.600 |

Faixas: 1–99 Bronze 1; 100–199 Bronze 2; 200–299 Bronze 3; 300–399 Prata 1; 400–499 Prata 2; 500–599 Prata 3; 600–699 Ouro 1; 700–799 Ouro 2; 800–998 Ouro 3; 999 Platina.

**O que foi conferido** (28/11/2026, em dois perfis públicos do PSXTrophies): os pontos por tipo somaram exatamente o total exibido nos dois. Os totais 310 platinas, 1.404 ouros, 3.676 pratas e 10.780 bronzes dão 491.340 pontos e nível 611, "Ouro 1", como o site mostrava. Os totais 9.654, 72.874, 50.455 e 128.439 dão 12.895.095 pontos e nível 999, "Platina". **Não conferidos:** os custos das faixas acima do nível 611 e os nomes das outras faixas, que vêm de conhecimento geral. Os dois casos entram nos testes.

Barra de progresso: pontos já ganhos dentro do nível divididos pelo custo do nível. No 999, a barra fica cheia.

## PlayStation

- Cada perfil digita os próprios quatro totais, de qualquer aparelho em que esteja logado. Inteiros de 0 a 1.000.000.
- Salvar os quatro em zero apaga o registro e tira a pessoa do ranking PlayStation.
- A tela mostra a data da última digitação e explica onde achar os totais no perfil da PlayStation (aplicativo ou console).
- Não depende dos jogos cadastrados no Nexus. Os jogos de PlayStation da biblioteca não alteram este nível.

## Steam

### Classificação

Regra aprovada, aplicada à porcentagem de jogadores que têm a conquista, arredondada a uma casa (a mesma que o visualizador mostra):

| Porcentagem | Tipo |
|---|---|
| até 10,0 | Ouro |
| acima de 10,0 até 30,0 | Prata |
| acima de 30,0 | Bronze |

**Platina:** uma por jogo quando todas as conquistas que a Steam lista para ele estão obtidas.

A raridade muda com o tempo. Cada sincronização classifica de novo, então o nível pode subir ou descer um pouco.

### Quando classifica

- Em **Sincronizar agora** (todos os jogos ou um só) e ao abrir **Ver troféus** de um jogo da Steam.
- A importação de jogos não classifica; a tela oferece sincronizar depois.
- Só pede a raridade dos jogos com pelo menos uma conquista obtida. A sincronização fica mais demorada: no máximo um pedido a mais por jogo nessas condições. A espera de 10 minutos da tela continua valendo.

### Jogo verificado

Um jogo fica **verificado** quando a Steam responde sobre ele:

- com conquistas, mesmo nenhuma obtida (guarda zeros e o total, substituindo a classificação anterior);
- ou dizendo que o jogo não tem conquistas (guarda total zero).

O aviso "jogos ainda não verificados" conta só os jogos ligados à Steam que nunca tiveram essa resposta.

### Falhas

- Se a raridade de um jogo não vier (erro ou resposta vazia), obtidas e total são atualizadas como hoje, e a **classificação anterior desse jogo é mantida**. Sem classificação anterior, o jogo continua não verificado e entra no aviso. O resultado da sincronização informa quantos ficaram sem classificação nova.
- Uma resposta de raridade que falhou **não pode ficar no cache**. Hoje um resultado vazio fica guardado por uma hora.
- Se a raridade vier, mas faltar a porcentagem de uma conquista específica, ela conta como bronze.

### O que entra no nível

- Só o que foi lido da conta Steam do próprio perfil por uma sincronização ou pelo visualizador. Números digitados à mão no editor não contam.
- Só jogos que estão na biblioteca e continuam ligados ao mesmo jogo da Steam. Apagar o jogo ou trocar a ligação tira os troféus dele do nível.
- O mesmo jogo da Steam cadastrado duas vezes conta uma vez (vale a classificação mais recente).
- Desligar a conta Steam não apaga o que já foi lido, como já acontece com as contagens.
- **Nunca se misturam duas contas.** Cada classificação guarda a conta Steam de onde veio. Se a conta ligada ao perfil for outra, as antigas deixam de contar; na primeira gravação feita com a conta nova, são apagadas as classificações das outras contas daquele perfil. Sem conta ligada, valem as guardadas. Esse identificador nunca aparece no ranking.
- Logo depois de atualizar o Nexus, o nível Steam fica vazio até a primeira sincronização. A tela avisa quantos jogos da Steam ainda não foram verificados.

### Permissões da Steam

As regras atuais não mudam: ligar a conta e **Sincronizar agora** exigem a permissão de **importar**. Um perfil com a permissão de troféus e sem a de importar vê o nível e o ranking, sem os botões de ligar e sincronizar, com o aviso para pedir a permissão ao administrador. **Ver troféus** continua classificando um jogo por vez.

## Ranking

Um ranking para cada parte, entre os perfis **ativos** deste Nexus que têm a permissão de troféus.

- Aparece na PlayStation quem salvou totais; na Steam, quem tem pontos (pelo menos um troféu).
- Ordem: pontos, depois platinas, ouros, pratas e, por fim, nome. Posições em sequência (1, 2, 3...).
- A linha da própria pessoa fica destacada.
- **PlayStation:** posição, foto e nome, nível e faixa, pontos, platina, ouro, prata, bronze, total de troféus e data da digitação.
- **Steam:** posição, foto e nome, nível e faixa, pontos, platina, ouro, prata, bronze, total, **completude** e **horas jogadas**.
- Completude: soma das conquistas obtidas dividida pela soma do total, só nos jogos classificados com pelo menos uma obtida. A fórmula do PSXTrophies não é conhecida; os números não são comparáveis.
- Horas jogadas: **lidas da Steam**, porque a sincronização atual não atualiza o tempo guardado na biblioteca (ele só vem da importação ou é digitado). A sincronização faz um único pedido a mais, com o tempo de todos os jogos da conta, e guarda o tempo junto da classificação, **sem alterar o campo de horas da biblioteca**. Somam-se os jogos verificados que entram no nível, cada jogo da Steam uma vez. Se o pedido falhar ou um jogo não vier na lista, vale o tempo guardado antes. O visualizador não atualiza horas.
- A PlayStation não mostra completude nem horas, porque os quatro totais não informam isso.

### Quem vê o quê

- Só quem entrou com um perfil que tem a permissão de troféus.
- Vale também pelo celular e de fora de casa. **Isto muda uma proteção atual:** hoje, de outro aparelho, ninguém vê a lista de perfis. Com o ranking, quem entrou passa a ver o **nome e a foto** das pessoas que aparecem nele, e o nome é também o que se digita para entrar (a senha continua necessária). Quem não entrou continua sem ver nada. E-mail nunca aparece: o campo de e-mail não é enviado e, como o cadastro hoje aceita "@" no nome, um nome com "@" aparece no ranking só com o que vem antes do "@".
- As fotos do ranking têm uma rota própria, que entrega só a miniatura do avatar atual de quem aparece no ranking. As demais imagens continuam privadas.
- Um perfil sem a permissão de troféus não vê o ranking e não aparece nele.

## Tela

Na página **Troféus**:

1. No alto, duas abas: **PlayStation** e **Steam**.
2. Cartão do nível: selo da faixa, número do nível, barra até o próximo, pontos e os quatro contadores. Na PlayStation, o botão **Digitar meus totais** (depois, **Editar**). Na Steam, **Sincronizar agora**, o aviso de jogos ainda não verificados ou, sem conta ligada, o botão para ligar (sem a permissão de importar, o aviso descrito em "Permissões da Steam"). A nota "Classificação calculada pelo Nexus pela raridade".
3. Ranking da aba escolhida. No celular, cada linha vira um cartão.
4. Abaixo, com o título **Sua biblioteca**, os totais e a lista de jogos como são hoje. O título separa as contagens da biblioteca (que incluem jogos digitados à mão) das contagens dos níveis. O texto sobre troféus manuais passa a citar a aba PlayStation.

O estilo usa o tema, a cor de destaque e os componentes atuais.

## Dados e segurança

- **Migração para o esquema v9:** uma tabela para os quatro totais por perfil e uma para a classificação por jogo (identificador do jogo na Steam, conta Steam de origem, ouro, prata, bronze, total, tempo jogado e data). Platina e nível são calculados, não guardados. Obtidas = ouro + prata + bronze. Apagar um jogo apaga a classificação dele. Nada existente é removido.
- Backup e restauração incluem as tabelas novas por serem parte do banco. Um backup antigo é migrado ao ser restaurado.
- **Antes de instalar:** backup conferido da biblioteca real, como cópia da pasta com o Nexus fechado.
- **Como voltar atrás (manual, basta documentar):** a versão anterior **não abre** uma biblioteca v9, e o botão Restaurar não serve para isso, porque a versão nova migra o backup para v9. Com o Nexus fechado: instalar a versão anterior e devolver o banco e as imagens da cópia feita antes da instalação. O que mudou depois da instalação se perde.
- **Todas** as rotas novas (ranking, foto do ranking e totais da PlayStation) exigem a permissão de troféus, cada uma declarada em `accounts.required_permission` e testada. Sem declaração, uma rota sob `/api/trofeus` cai na permissão de importar, e fora dali fica liberada a qualquer perfil logado. A rota de totais grava somente no perfil da sessão.
- Instalar e enviar ao GitHub continuam pedindo OK do dono.

## Testes esperados

- Pontos e níveis: os dois casos conferidos, os limites de cada faixa, 0 ponto e o teto 999.
- Classificação: valores em 10,0 e 30,0, porcentagem ausente em uma conquista, platina.
- Falha de raridade: classificação mantida, nada rebaixado, falha fora do cache.
- Ranking: ordem e desempates, quem aparece, permissão, de outro aparelho sem login recusado, ausência de e-mail, foto só de quem está no ranking.
- Troca de conta Steam sem mistura; jogo sem nenhuma obtida e jogo sem conquistas saem do aviso.
- Horas: lidas da Steam, campo da biblioteca intacto, falha mantém o valor anterior, jogo repetido conta uma vez.
- Perfil com troféus e sem importar; nome com "@" no ranking.
- Migração v8 para v9 e restauração de um backup v8.
- Tela: conferência em largura de computador e em 375 px, com biblioteca sintética.

## Decisões tomadas por mim, para o dono conferir

1. Ranking com nomes e fotos visível também de fora de casa, para quem entrou.
2. Aparecem todos os perfis ativos que têm dados; não há opção individual de se esconder.
3. PlayStation sem completude e sem horas.
4. Fórmula da completude; horas lidas da Steam, sem mexer nas horas da biblioteca.
5. RetroAchievements fora dos níveis.
6. Falha de raridade mantém a classificação anterior.
7. A lista de jogos atual continua embaixo, sem mudança de comportamento.
8. Perfil sem a permissão de troféus fica fora do ranking.
9. Trocar a conta Steam de um perfil descarta a classificação da conta anterior.
10. Sem a permissão de importar, o perfil vê nível e ranking, mas não sincroniza tudo.
11. Nome com "@" aparece só com o começo.
12. Voltar à versão anterior é um procedimento manual que perde o que mudou depois da instalação.

## Fica a cargo de quem construir

Nomes de rotas, tabelas, arquivos e componentes; formato das respostas; arranjo visual dos cartões dentro do tema atual. Sugestão: cálculo de pontos, nível e ranking no serviço, em funções sem acesso a rede, com a tela apenas exibindo.

## Outras sessões no mesmo projeto

Há mais sessões trabalhando na mesma pasta. A pasta de trabalho não tem histórico Git: duas pessoas ou agentes no mesmo arquivo podem se sobrescrever sem aviso, e gerar versão ou publicar leva tudo o que estiver nela, inclusive trabalho pela metade. Para esta entrega:

- Construir numa **cópia de trabalho separada** (`git worktree` do clone `nexus-desktop/work/publicacao`, dentro de `work/`, que o build e a publicação ignoram). Assim uma migração v9 incompleta nunca entra numa versão gerada por outra sessão. Este documento ainda não está no clone: copiá-lo para a cópia separada.
- Antes de começar, reler o código atual. Este desenho foi escrito em 28/11/2026, no dia em que outra sessão mudou `trophies.py`, `TrophyHub.tsx`, `api.ts` e `styles.css` (commits `07e8c8a` e `b8e256a`).
- Trazer o resultado para a pasta comum só com as outras sessões paradas, juntando as mudanças feitas nelas no intervalo, sem substituir arquivos inteiros, e rodando todos os testes depois.

## Onde mexer

`backend/nexus_backend/trophies.py` (sincronização, visualizador, cache de raridade), `database.py` (migração), `api.py`, `accounts.py` (permissões), `src/features/library/TrophyHub.tsx`, `src/services/api.ts`, `src/styles.css`.
