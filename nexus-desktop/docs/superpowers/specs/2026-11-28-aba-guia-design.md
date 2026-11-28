# Aba "Guia" de cada jogo (desenho, 28/11/2026)

**Situação:** aprovado pelo usuário em 28/11/2026.

## O que se quer e por quê

Pedido do usuário: ao escolher um jogo (sincronizado ou manual), ver um guia com andamento, platina, como jogar e onde está cada colecionável, parecido com `https://mypst.com.br/guias/10-alan-wake-ii`. Escolha do usuário, entre três caminhos: **aba completa** dentro do Nexus.

## Abordagens consideradas

1. **Aba completa (escolhida):** o formato da página de referência. Conquistas vindas da fonte ligada, o resto preenchido pelo perfil, mais atalhos para guias na internet.
2. **Só links:** busca e link salvo. Rápido, mas o conteúdo fica fora do Nexus.
3. **Importação com autorização:** só se o dono do site autorizar e combinar como entregar o conteúdo. Fica para depois.

## Não entra (de propósito)

- Copiar, raspar ou embutir textos, imagens ou mapas de guias de outros sites. São trabalho de quem escreveu.
- Texto de guia gerado automaticamente (poderia inventar onde está um colecionável).
- Imagens ou mapas dentro do guia, comentários, e compartilhar guia entre perfis (primeira versão).

Também seria fracasso: perder o que a pessoa escreveu, mesmo que o resto funcione.

## Onde fica

Na página do jogo (`GamePage.tsx`), duas abas: **Detalhes** (o que existe hoje) e **Guia**. No computador, índice ao lado, como na referência; no celular (375 px), atalhos no topo, sem rolagem lateral. Início, os cartões de *Meus jogos* e a adição rápida já passam por essa página. A tela **Troféus** e o item "Ver troféus" do menu do cartão abrem só o visualizador, então ganham um botão **Guia** que abre a página do jogo já nessa aba.

## Seções da aba

1. **Resumo do jogo:** dificuldade (1 a 10), horas até a platina, jogadas mínimas, troféus perdíveis (texto), a dificuldade afeta troféus? (sim / não / não sei + observação), troféus com defeito (texto). Quando a ficha do jogo tiver o tempo de 100% (`ficha.tempo_completo`), ele aparece como sugestão das horas, sem preencher sozinho.
2. **Guias na internet:**
   - Botões que abrem **no navegador**, só quando a pessoa toca: busca no myPSt e no PSNProfiles (busca na web limitada ao site: `site:mypst.com.br` / `site:psnprofiles.com` + nome do jogo), busca no YouTube, e, para jogos da Steam, os guias da comunidade (`https://steamcommunity.com/app/{appid}/guides/`). Quem constrói confere se cada endereço abre.
   - **Meu guia salvo:** um link `https` por jogo, mostrado com o nome do site e o botão "Abrir". Nunca é carregado pelo Nexus.
3. **Introdução:** texto livre.
4. **Roteiro em etapas:** etapas ordenáveis (subir e descer), cada uma com título, texto, conquistas dessa etapa (escolhidas da lista) e a marca "feita".
5. **Troféus:**
   - **Lista da fonte** (jogo ligado à Steam ou ao RetroAchievements): vem da rota que já existe (`GET /api/trofeus/jogo/{id}`): nome, descrição, ícone, obtida e data, raridade quando a fonte informar. Em cada uma: **dica** e a marca **perdível**. "Obtida" vem da fonte e não se edita. A consulta só acontece quando a pessoa toca em **Carregar conquistas**; abrir a aba ou rolar a página não consulta nada. A rota continua gravando a contagem no jogo, como hoje, e o botão avisa isso. Jogo ligado que não tem conquistas mostra essa informação e oferece a lista própria.
   - **Lista própria** (jogo manual ou ligado só a uma fonte sem conquistas, como IGDB e Wikipedia): a pessoa cria os itens (nome, descrição, obtida, perdível, dica). Essa lista **não** altera os campos de contagem do jogo nem os níveis e o ranking.
   - **Jogo ligado a uma fonte:** a pessoa escolhe qual das duas listas usar (ver "Qual lista o guia mostra"). O mesmo guia guarda as duas.
   - Cada dica é presa à origem (`fonte`, `id_externo`, id da conquista) e guarda o nome. Se a ligação do jogo mudar, nada é apagado: o que era da ligação anterior aparece em **Anotações de uma ligação anterior**, só para leitura e exclusão. Assim uma dica nunca cai em outra conquista com o mesmo id.
   - Se a fonte estiver fora, sem vínculo ou sem a permissão "trofeus", as dicas continuam visíveis com o nome guardado, e a tela diz por que a lista não veio.
6. **Colecionáveis:** itens com grupo (ex.: capítulo), nome, "onde está" e a marca "peguei". Agrupados, com contagem por grupo e total.

Cada seção vazia mostra uma frase curta dizendo o que escrever ali.

## Ler e editar

A aba abre em leitura. As marcas ("feita", "peguei", "obtida" da lista própria) funcionam na leitura e salvam na hora. Textos e listas mudam no modo "Editar guia", com **Salvar** e **Cancelar**; sair por dentro do app com alterações não salvas pede confirmação, inclusive por "Adicionar jogo". Enquanto se edita, um **rascunho** fica guardado no aparelho (por perfil e jogo) e é oferecido de volta se o app fechar, a sessão cair ou a página recarregar; salvar ou descartar apaga o rascunho. Isso cobre o fechamento da janela do aplicativo, que o app não consegue interceptar com segurança. Apagar etapa, item da lista própria ou grupo pede confirmação.

## Dados

- Migração **10** (hoje o esquema é 9): tabela `guias` (`jogo_id` chave primária, referência a `jogos` com exclusão em cascata; `conteudo` JSON; `versao` inteiro; `atualizado`). O dono é o dono do jogo. Entra no backup por estar no banco.
- Formato fechado e validado (modelo `Guia` em `models.py`): `resumo`, `introducao` (até 5000), `link` (vazio ou `https`, até 500), `etapas` (até 40: `id`, `titulo` 120, `texto` 5000, `trofeus` lista de referências `{origem, id, nome}`, `feita`), `dicas` (até 600: `{origem, id, nome, dica 2000, perdivel}`; `origem` é `fonte:id_externo` ou `propria`), `manuais` (até 300), `coletaveis` (até 1000: `id`, `grupo` 80, `nome` 120, `onde` 500, `pego`). Guia inteiro limitado a 500 KB.
- Rotas, só para o perfil dono (`owned`): `GET /api/jogos/{id}/guia` (guia vazio com `versao` 0 se não existir) e `PUT /api/jogos/{id}/guia` com a `versao` lida. Versão diferente da atual responde **409** sem gravar: a tela avisa que o guia mudou em outro aparelho, mantém o que foi digitado e oferece recarregar.
- Excluir o jogo exclui o guia; a confirmação de exclusão passa a avisar quando houver guia.

As etapas guardam o nome de cada conquista escolhida, então aparecem completas sem consultar a fonte. Para **escolher** conquistas numa etapa é preciso ter carregado a lista.

## Qual lista o guia mostra (decidido pelo usuário em 28/11/2026)

Um jogo de console pode estar ligado à Steam só porque a capa e a ficha vieram de lá. Por isso, em cada jogo ligado à Steam ou ao RetroAchievements a pessoa **escolhe** entre a lista da fonte ("Conquistas da Steam" ou "do RetroAchievements") e **Minha lista**. O padrão é a lista da fonte para jogos de PC (e para os do RetroAchievements) e Minha lista para as demais plataformas ligadas à Steam. A escolha fica salva no guia (campo `lista`: vazio para o padrão, `fonte` ou `propria`). Trocar não apaga nada de nenhuma das duas. Com Minha lista escolhida, o guia não consulta a fonte e não muda a contagem do jogo. Jogo sem ligação usa Minha lista.

## Decisões minhas (confira)

1. Cada perfil tem o próprio guia, como já acontece com os jogos.
2. Dificuldade de 1 a 10.
3. Sem imagens na primeira versão.
4. Guia disponível para qualquer perfil nos próprios jogos; só a lista vinda da fonte depende da permissão "trofeus".

## Restrições e ordem

- Interface em português do Brasil; nada de dados de exemplo na biblioteca real (testes só em `work/ui-test-library`).
- Outra sessão está alterando os troféus na mesma pasta (esquema 9, `api.py`, `trophies.py`, `api.ts`). A construção só começa com ela parada e depois de conferir o estado do código.
- Instalar e enviar ao GitHub dependem de OK.

## Pronto quando

- Testes do servidor: migração 9 → 10 sem perder dados; ler e salvar; outro perfil recebe 404; limites e link fora de `https` recusados; 409 em versão velha sem alterar o salvo; exclusão em cascata; backup e restauração com o guia.
- Testes da tela (funções puras): progresso de etapas e colecionáveis, endereços de busca com nomes com acento e símbolos, junção da lista da fonte com as dicas (inclusive fonte indisponível).
- Conferência no navegador com a biblioteca de teste, em computador e em 375 px: jogo ligado e jogo manual.

## Acréscimo: parte "Vídeos" (pedido de 28/11/2026)

**Situação deste acréscimo:** aprovado pelo usuário em 28/11/2026.

**Pedido:** mostrar na Guia vídeos ou playlists do YouTube sobre o jogo, com o link. Escolha do usuário: **com busca automática** (a outra opção era só colar o link).

**O que a pessoa vê** (seção nova, depois de "Guias na internet"):

- **Meus vídeos** (até 20 por guia): capa, título e canal, uma anotação própria opcional, **Assistir aqui** e **Abrir no YouTube**. O reprodutor oficial (`youtube-nocookie.com`) só é carregado quando a pessoa toca em Assistir.
- **Adicionar por link** (em "Editar guia"): aceita endereços de vídeo (`watch?v=`, `youtu.be/`, `shorts/`) e de playlist (`playlist?list=`). Endereço com vídeo e playlist juntos pergunta qual guardar. Outros sites são recusados.
- **Procurar vídeos:** texto de busca já preenchido com o nome do jogo mais "guia troféus platina", editável (até 100 caracteres). Mostra até 10 vídeos e playlists; cada um tem **Guardar no guia**. Nada entra sozinho. Sem chave guardada, o botão explica que o administrador precisa guardar uma. Links para os Termos do YouTube e a Política de Privacidade do Google ficam junto dos resultados.

**Chave:** o administrador cria uma chave gratuita da YouTube Data API v3 no Google Cloud (restrita a essa API) e a guarda em *Ajustes → Importar e troféus*, só no computador, como a da Steam. Fica em `youtube-chave.json`, nunca volta ao navegador, não entra no backup e é bloqueada na publicação.

**Serviço:** consulta só `www.googleapis.com`, com `safeSearch=strict`, região BR e idioma português. Resultados ficam em memória por até 6 horas para poupar o limite; limite por perfil de 10 buscas a cada 10 minutos. O limite gratuito do Google é de cerca de 100 buscas por dia para todos os perfis juntos; recusa do Google vira um aviso que cita limite do dia ou chave.

**Dados:** o guia guarda só `videos`: lista de `{tipo: "video" | "playlist", id, nota}` (nota até 120). **Título, canal e capa não são gravados** (as regras do YouTube limitam a 30 dias o armazenamento desses dados): são pedidos na hora ao endereço público de incorporação do YouTube (`oembed`), pelo serviço, e as capas passam pelo serviço como as demais prévias do app. Sem resposta, o cartão mostra "Vídeo do YouTube", a nota e o botão de abrir. Guias antigos sem `videos` continuam válidos; não há migração de banco.

**Decisões minhas (confira):** busca no modo restrito, porque há perfil que pode ser de criança; qualquer perfil ativo pode buscar nos próprios jogos; capa e título dos vídeos guardados carregam ao abrir a aba (o Google recebe o código desses vídeos), o reprodutor só ao tocar; a busca só acontece quando a pessoa toca no botão, e o texto pesquisado vai para o Google.

**Pronto quando:** testes de leitura dos tipos de link (e recusa de outros sites), limites, chave só do administrador e nunca devolvida, busca com a resposta do Google simulada, recusa e limite, e guia antigo sem `videos`; na tela, adicionar por link, busca simulada, assistir e 375 px. A busca real e o reprodutor no aplicativo instalado e no celular só podem ser conferidos com a chave do usuário.

## Fica a cargo de quem constrói

Nomes dos componentes e estilos, seguindo o que o projeto já usa; arrumação visual do índice.
