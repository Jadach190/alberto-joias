# Site Carlos Alberto Joias com painel de administração

## O que tem nesta pasta
- `public/` é o site que o cliente vê: `index.html` (página principal), `portfolio.html`, as fotos em `public/img/` e a lista de peças em `public/data/pecas.json`.
- `public/admin/` é o painel com senha. Endereço: **endereço-do-site/admin**. Também há um link discreto **Administração** no rodapé das duas páginas. Sem a senha ninguém entra.
- `netlify/functions/api.mjs` guarda as peças e as fotos que você mudar no painel (armazenamento do próprio Netlify, não precisa de outra conta).
- `PUBLICAR-NO-NETLIFY.bat` publica o site com o painel funcionando (dois cliques).
- `netlify.toml`, `package.json`, `package-lock.json` e `public/_headers` são configurações. Não mexa nem apague.

Quando você muda algo no painel e clica em **Salvar alterações**, o site já mostra a mudança para todo mundo. **Não precisa publicar de novo.**

## Senha do painel
A senha está no arquivo `SENHA-DO-PAINEL.txt` (só neste computador; ele não vai para o GitHub nem para o site). Anote em lugar seguro.
A senha não fica escrita no código: o código guarda só uma impressão digital criptografada dela.

Para trocar sem mexer no código: no Netlify vá em **Site configuration → Environment variables**, crie `ADMIN_PASSWORD` com a senha nova e publique de novo. As sessões abertas com a senha antiga deixam de valer sozinhas.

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

## Proteções (iguais às do painel RaraLuz)
- Depois de 5 senhas erradas, o endereço fica bloqueado por 15 minutos. Com mais de 100 senhas erradas em 15 minutos no total, o login pausa para todos.
- Ao sair do painel (botão **Sair**, fechar a aba, recarregar), a sessão acaba e a senha é pedida de novo. A sessão dura no máximo 8 horas.
- Só o próprio site pode enviar alterações. O painel só aceita imagens JPG, PNG ou WEBP de verdade. Textos são limpos antes de salvar.
- Cabeçalhos de segurança no site todo (`public/_headers`).

## O que continua fixo no código
Os textos das seções da página principal, o WhatsApp (73) 98161-2552, o endereço e os serviços. Para mudar, peça ao Claude.

## Testar no computador (opcional)
Com o Node instalado, rode `node servidor-local.mjs` dentro da pasta e abra http://localhost:8080 (painel em /admin). O que for salvo nesse teste fica só no computador.
