# Usar o Nexus fora de casa, pelo celular

O Tailscale cria uma rede particular só entre os seus aparelhos. O celular fala direto com o seu computador, de qualquer lugar. Em casa continua tudo como antes.

**Precisa estar assim:** computador ligado **sem suspender**, Nexus aberto e Tailscale conectado no computador.

## Preparar (uma vez só)

**No celular**

1. Instale o aplicativo **Tailscale** pela loja oficial (Play Store ou App Store).
2. Entre com **a mesma conta** usada no computador e deixe-o ligado. O computador deve aparecer na lista do aplicativo.

**No computador**

3. Abra o Nexus em **Ajustes → Celular**.
4. Clique em **Ligar**. Se já estava ligado logo após a atualização, confira se aparece o quadro **De fora de casa (Tailscale)**. Se aparecer um aviso no lugar do endereço, clique em **Desligar** e depois em **Ligar**.
5. Anote o primeiro endereço de **De fora de casa**. Ele começa com `https://100.` e termina com a porta, por exemplo `https://100.x.y.z:8443`.

**No celular**

6. Desligue o Wi-Fi para usar os **dados móveis**, com o Tailscale ligado.
7. Abra o endereço anotado no **Chrome** (Android) ou no Safari (iPhone). A página deve abrir **sem aviso**. Se aparecer "não segura" ou aviso de certificado, não se acostume a ignorar: veja [Aviso de certificado](#aviso-de-certificado).
8. A tela já abre com os campos de **usuário** e **senha**. Em usuário, digite o **nome do perfil ou o e-mail**; para saber quais são, veja no computador o quadro *Como você entra*, em **Ajustes → Perfil**, onde também dá para mudá-los. É um endereço novo, por isso o celular pede a senha outra vez. Ainda sem conta, use **Criar cadastro** e aguarde a aprovação do administrador.
9. No menu do navegador, toque em **Adicionar à tela inicial**. **Use este ícone novo**: ele funciona em casa e fora, desde que o Tailscale esteja ligado. O ícone antigo só funciona no Wi-Fi de casa.

## Aviso de certificado

O Nexus usa um certificado criado no seu computador. O celular só confia nele depois que você instala o arquivo `nexus-ca.crt`. Sem isso o aviso é esperado.

No Android (os nomes dos menus mudam um pouco conforme a marca):

1. Com o Tailscale ligado, abra no celular o endereço de fora seguido de `/api/acesso-rede/ca.crt` e deixe baixar o arquivo. Se o aviso aparecer, é seguro prosseguir **só para baixar este arquivo pelo endereço do Tailscale**, que já é uma conexão cifrada até o seu computador.
   **Não instale tocando no arquivo baixado.** Nas versões recentes, o Android recusa e avisa que o certificado de autoridade deve ser instalado pelas Configurações. Isso é normal: feche a mensagem; o arquivo continua em Downloads.
2. Em Configurações, pesquise por **certificado**. Escolha **Instalar certificado → Certificado de CA** (não escolha "VPN e apps" nem "Wi-Fi") e selecione `nexus-ca.crt`. O Android avisa que a rede pode ser monitorada: é o aviso padrão para qualquer autoridade instalada à mão.
   Em celulares Samsung, o caminho costuma ser **Configurações → Segurança e privacidade → Mais configurações de segurança → Instalar do armazenamento do dispositivo → Certificado CA**; depois escolha o arquivo em Downloads.
3. Confira que é a sua: nos detalhes do certificado, a impressão digital SHA-256 deve ser igual à mostrada no computador em **Ajustes → Celular**.
4. Feche o Chrome por completo, abra de novo e acesse o endereço. Deve aparecer sem aviso.

No iPhone: abra o arquivo, instale o perfil em Ajustes e ative a confiança em **Ajustes → Geral → Sobre → Ajustes de Confiança de Certificado**.

Alguns navegadores, como o Firefox no Android, por padrão não usam certificados instalados à mão.

Quem tivesse a chave dessa autoridade poderia enganar o seu celular. A chave fica só no computador, na pasta de dados do Nexus: não compartilhe essa pasta nem cópias dela. Se deixar de usar o Nexus no celular, remova o certificado do celular.

## O que não dá para fazer de fora (de propósito)

Ver a lista de perfis, usar "Esqueci a senha", administrar pessoas, ligar ou desligar o acesso, vincular contas de troféus, fazer backup, restaurar e atualizar o Nexus. Tudo isso fica só no computador, mesmo para o administrador.

## Se não abrir

- **O computador está ligado e sem suspender?** O Nexus está aberto?
- **O Tailscale está ligado nos dois aparelhos?** O Android só aceita uma VPN por vez: outra VPN ligada desliga o Tailscale.
- **O Nexus foi aberto antes de o Tailscale conectar?** Em Ajustes → Celular, desligue e ligue o acesso.
- **Está tudo certo e a página só fica carregando?** O firewall (neste computador, o Kaspersky) pode estar bloqueando a rede do Tailscale. Em *Configurações → Configurações de segurança → Firewall → Redes disponíveis*, veja a rede do **Tailscale**. Mudar o tipo dela para **Local** libera os seus aparelhos do Tailscale a alcançar este computador como se estivessem em casa. É uma mudança de segurança: faça somente se a sua rede Tailscale tiver apenas aparelhos seus.
- **Parou depois de alguns meses?** O Tailscale pode pedir um novo login no computador de tempos em tempos.

## Cuidados

- **Não use Tailscale Serve nem Funnel** com o Nexus. Também não use túnel, proxy ou redirecionamento de porta no roteador. Essas opções repassam os visitantes através do próprio computador, e o Nexus não foi feito para ficar exposto na internet. Ele tem uma segunda proteção contra isso, mas ela não torna o repasse seguro.
- Só coloque na sua rede Tailscale aparelhos em que você confia. Quem estiver nela chega à tela de entrada do Nexus (ainda precisa de senha, e cadastro novo espera a sua aprovação).
- Use uma senha forte e deixe o celular com bloqueio de tela.
- Perdeu o celular? Remova-o da sua conta no site do Tailscale e, no Nexus do computador, troque a sua senha (isso esquece os aparelhos lembrados).
