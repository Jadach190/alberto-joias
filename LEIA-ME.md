# Site Carlos Alberto Joias com painel de administração

## O que tem nesta pasta
- `public/` é o site que o cliente vê: `index.html` (página principal), `portfolio.html`, as fotos em `public/img/` e a lista de peças em `public/data/pecas.json`.
- `public/admin/` é o painel. Ele abre dentro do catálogo: no portfólio, clique em **Administração** (no rodapé) ou entre em **endereço-do-site/portfolio.html#admin**. Também abre direto em **endereço-do-site/admin**. Os clientes só veem esse link pequeno no fim da página, e sem a senha e o código do celular não entram.
- `netlify/functions/api.mjs` guarda as peças, as fotos, as cópias de segurança e o histórico de acessos (armazenamento do próprio Netlify, não precisa de outra conta).
- `PUBLICAR-NO-NETLIFY.bat` publica o site com o painel funcionando (dois cliques).
- `netlify.toml`, `package.json`, `package-lock.json` e `public/_headers` são configurações. Não mexa nem apague.

Quando você muda algo no painel e clica em **Salvar alterações**, o site já mostra a mudança para todo mundo. **Não precisa publicar de novo.**

## Primeiro acesso
1. Abra `endereço-do-site/admin` e entre com a senha do arquivo `SENHA-DO-PAINEL.txt` (esse arquivo fica só neste computador; não vai para o GitHub nem para o site).
2. O painel pede para ativar a **verificação em duas etapas**: instale no celular o **Google Authenticator** ou o **Microsoft Authenticator**, toque em **+** e escaneie o QR code. Digite o código de 6 dígitos que aparecer.
3. O painel mostra **8 códigos de recuperação**. Anote no papel e guarde longe do computador. Eles aparecem só uma vez.
4. Clique em **Salvar alterações** para ativar o painel.
5. Em **Segurança → Trocar senha**, troque a senha inicial por uma só sua (mínimo 12 caracteres). A senha nova não fica escrita em lugar nenhum do código.

Dali em diante, para entrar: **senha + código do aplicativo no celular**.

## Proteções do painel
1. **Senha + código do celular** (verificação em duas etapas obrigatória). Quem descobrir a senha não entra sem o seu celular.
2. **Códigos de recuperação** de uso único para quando o celular não estiver à mão.
3. **Tentativas limitadas:** depois de 5 senhas ou códigos errados, o endereço fica bloqueado por 15 minutos, mesmo com a senha certa. Com mais de 100 erros em 15 minutos no total (ataque de vários computadores), o login pausa para todos.
4. **Sessão curta e presa ao aparelho:** o painel fecha sozinho após 15 minutos sem uso, a sessão dura no máximo 8 horas e não funciona se for copiada para outro aparelho ou navegador.
5. **Sair encerra tudo:** ao clicar em **Sair**, fechar a aba, recarregar ou trocar a senha, a sessão acaba em **todos** os aparelhos.
6. **Histórico de acessos** (Segurança → Acessos): cada entrada, senha errada, bloqueio e salvamento, com data, aparelho e parte do IP. Tentativas suspeitas aparecem em vermelho.
7. **Cópia automática** a cada salvamento (as últimas 30). Se alguém apagar ou bagunçar as peças, restaure em **Segurança → Versões salvas**.
8. **Só o próprio site pode enviar alterações:** pedidos vindos de outros sites são recusados.
9. **Fotos verificadas:** só JPG, PNG ou WEBP de verdade (arquivo disfarçado é recusado). A foto é redesenhada antes de enviar, o que também apaga dados escondidos como a localização do GPS.
10. **Nada de código malicioso:** nomes, descrições e endereços de fotos são limpos antes de salvar; fotos de outros sites são recusadas.
11. **Campo-armadilha contra robôs** no login.
12. **Painel blindado no navegador:** não roda nenhum script embutido nem de fora, só abre dentro do próprio site (nunca dentro de site de outra pessoa), não fica guardado em cache e não aparece no Google.
13. **Limite de salvamentos e de fotos** por período, para ninguém encher o armazenamento.

Dicas: não entre no painel em computador público e clique em **Sair** ao terminar. De vez em quando, olhe o histórico de acessos.

## Perdi o celular
- Entre com a senha e **um código de recuperação** no lugar do código do aplicativo. Cada código funciona uma vez; o painel avisa quantos restam.
- Para configurar um celular novo (ou se acabarem os códigos): no Netlify, abra **Blobs** (ou **Site configuration → Blobs**), entre no armazenamento **security** e apague o item **totp**. No próximo acesso, o painel pede para escanear um QR code novo.

## Esqueci a senha
No Netlify, vá em **Site configuration → Environment variables**, crie `ADMIN_PASSWORD` com uma senha nova e publique de novo. Essa senha passa a valer no lugar de qualquer outra (a verificação pelo celular continua valendo).

## Como publicar
1. Instale o **Node.js** (versão LTS) em https://nodejs.org, se ainda não tiver.
2. Dê **dois cliques em `PUBLICAR-NO-NETLIFY.bat`**.
   Se o Windows mostrar "O Windows protegeu o computador", clique em **Mais informações → Executar assim mesmo**.
3. O navegador abre o Netlify: entre na conta e clique em **Authorize**. Volte para a janela preta.
4. Na primeira vez ele pergunta qual site usar: escolha **criar um site novo** (ou usar um existente, se já tiver criado).
5. No fim aparece o endereço do site. O painel fica em `endereço-do-site/admin`.

Outro jeito: conectar o repositório do GitHub no Netlify (**Add new site → Import an existing project**). A cada mudança no GitHub, o Netlify publica sozinho, com o painel.

## Usando o painel
- **+ Nova peça:** nome, categoria, data, descrição, detalhes técnicos (um por linha, ex.: `Metal: Ouro 18k`), etiquetas, link do post no Instagram e foto. A foto é reduzida sozinha para ficar leve.
- **Editar, Duplicar, Excluir.** **Ativa** esconde a peça do site sem apagar.
- **↑ ↓** mudam a ordem. A ordem da lista é a ordem no portfólio e na galeria.
- **★ Destaque:** a peça entra nas cenas grandes do portfólio (no máximo 6).
- **Mostrar na galeria da página inicial:** as 10 primeiras marcadas aparecem na galeria da página principal.
- Depois de mexer, clique em **Salvar alterações**.
- Peça sem foto não aparece no site.

## O que continua fixo no código
Os textos das seções da página principal, o WhatsApp (73) 98161-2552, o endereço e os serviços. Para mudar, peça ao Claude.

## Testar no computador (opcional)
Com o Node instalado, rode `node servidor-local.mjs` dentro da pasta e abra http://localhost:8080/admin. O que for salvo nesse teste fica só no computador (pasta `.dados-locais`).
