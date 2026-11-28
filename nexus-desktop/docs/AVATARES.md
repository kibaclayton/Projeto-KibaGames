# Estúdio de avatares — 28/11/2026

Em **Ajustes → Perfil**, a antiga área de fotos passa a ter uma galeria de escolha inspirada em apps de streaming. A tela principal mostra a foto atual e os cinco espaços de troca rápida. O catálogo fica em uma janela separada, aberta ao clicar no **+** de um espaço ou no lápis de um avatar salvo. As abas **Dos meus jogos** e **Na internet** separam as fontes. Os estilos respeitam o tema, a cor de destaque e a preferência de movimento reduzido.

## Uso

1. Clique no **+** de um dos cinco espaços para abrir a escolha de avatar. O espaço clicado já vem selecionado. Na aba Dos meus jogos, os filtros são Todos, Minha biblioteca, Quero jogar e Favoritos; a busca pelo nome tem atraso de 300 ms.
2. Ajuste o enquadramento com arraste e zoom. Quando o jogo tem capa e fundo, escolha qual dessas artes deseja usar. A prévia circular acompanha a apresentação do avatar no restante do app.
3. Confirme o espaço e clique em **Salvar e usar avatar**. A janela fecha e o novo avatar fica disponível na troca rápida. Com a galeria cheia, a substituição precisa ser escolhida explicitamente. Voltar do recorte retorna à escolha de imagem; fechar a janela cancela sem trocar nenhuma foto.
4. Depois, basta clicar em um avatar salvo para ativá-lo. O lápis escolhe o espaço que será substituído; a lixeira pede confirmação antes de removê-lo.

Também permanecem o envio de JPEG, PNG e WebP de até 10 MB e a busca no Wikimedia Commons, com atribuição e licença. As opções dos jogos usam as artes já cadastradas: não são um serviço novo de busca automática de retratos de personagens.

## Implementação

- `src/features/account/ProfileAvatars.tsx`: catálogo, filtros, cinco espaços, modal de recorte e integração com as rotas existentes da conta.
- `src/features/account/profile-avatars.css`: layout responsivo, estados de foco/seleção/hover e movimento reduzido.
- `src/components/AccountPanel.tsx`: incorpora o novo componente, mantendo os formulários de senha e aparelhos lembrados.
- `src/components/AvatarCropper.tsx`: reaproveitado com bloqueio de confirmação enquanto nenhum espaço foi escolhido e tratamento de falha de imagem.
- `GET /api/avatares/jogos`: consulta autenticada paginada, exclusiva do perfil atual. Parâmetros: `categoria` (`todos`, `biblioteca`, `quero`, `favoritos`), `busca`, `pagina` e `limite` (18 por padrão, máximo 36).
- `backend/nexus_backend/avatars.py`: consulta apenas jogos com capa ou fundo. Favoritos aparecem primeiro. Minha biblioteca exclui a situação Desejo; Quero jogar inclui a fila e a lista de desejos, usando a mesma classificação das outras telas.

Os resultados não carregam notas ou dados privados de outros perfis. A busca usa parâmetros SQL e escapa os caracteres especiais do LIKE. O catálogo só é consultado quando a janela é aberta na aba Dos meus jogos. As miniaturas só são requisitadas ao se aproximarem da área visível; o arquivo maior só é aberto para recortar. Requisições antigas são canceladas e as URLs de imagens em memória são liberadas. O catálogo carrega 18 jogos por vez.

O recorte é enviado ao processamento WebP existente como uma nova imagem do tipo avatar. A capa e o fundo originais não são editados. A estrutura de banco e o limite de cinco fotos permanecem os mesmos; não há migração adicional.

## Verificação

- Compilação TypeScript e Vite (`pnpm build`).
- Testes de frontend existentes (`pnpm test`).
- Testes de API em `backend/tests/test_avatar_game_art.py` e regressões em `test_melhorias.py`: autenticação, isolamento, filtros, paginação, busca por acentos/caracteres especiais, cinco espaços e preservação da capa.
- Conferência no Chrome com cópia isolada de nomes e artes: salvar recorte, ativar foto salva, filtros, busca sem resultado, upload local, galeria cheia, cancelamento de substituição, remoção e layout de celular.

A revisão visual do usuário antecede a publicação desta alteração no GitHub.
