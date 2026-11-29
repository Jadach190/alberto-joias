@echo off
rem Publica o site Carlos Alberto Joias no Netlify COM o painel de administracao funcionando.
rem Precisa do Node.js instalado (https://nodejs.org) e de uma conta no Netlify.
cd /d "%~dp0"
echo.
echo  ==============================================
echo   Publicar o site Carlos Alberto Joias no Netlify
echo  ==============================================
echo.
where node >nul 2>nul
if errorlevel 1 (
  echo  O Node.js nao esta instalado neste computador.
  echo  Baixe e instale em https://nodejs.org e depois abra este arquivo de novo.
  echo.
  pause
  exit /b 1
)
echo  1. Vai abrir o navegador para voce entrar na sua conta do Netlify.
echo     Clique em "Authorize" e volte para esta janela.
echo.
call npx -y netlify-cli login
if errorlevel 1 goto erro
echo.
echo  Preparando os arquivos do painel...
call npm install --no-audit --no-fund
if errorlevel 1 goto erro
echo.
echo  2. Agora o site sera publicado.
echo     Na primeira vez ele pergunta qual site usar:
echo       - se o site ja existe no Netlify, escolha a opcao de usar um site existente (Link) e selecione-o;
echo       - se ainda nao existe, escolha a opcao de criar um site novo (Create).
echo.
call npx -y netlify-cli deploy --prod
if errorlevel 1 goto erro
echo.
echo  Pronto! O endereco do site aparece acima, na linha "Production URL" (ou "Deployed to production").
echo  O painel fica em: endereco-do-site/admin
echo.
pause
exit /b 0
:erro
echo.
echo  Algo deu errado. Tire um print desta janela e mande para o Claude.
echo.
pause
exit /b 1
