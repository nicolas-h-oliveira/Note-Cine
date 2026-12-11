# Validação do perfil Note Cine

`profile.integration.cjs` testa o PHP e o MySQL reais usando uma base temporária
`notecine_test_<identificador>`. Nenhum cadastro de produção é alterado pelos testes.
O esquema é copiado da base `filmezim`; imagens públicas já cadastradas são
reutilizadas apenas nas capturas da base isolada. A base temporária e os uploads
criados pelo teste são removidos ao finalizar, inclusive em caso de falha.

## Executar no Windows/XAMPP

Requisitos: MySQL local iniciado, PHP com PDO MySQL/mbstring, Node.js e Google Chrome.
O teste usa a porta local 8787. Playwright é uma ferramenta de desenvolvimento;
nenhuma dependência nova é carregada pelo site.

```powershell
$testTools = Join-Path $env:TEMP 'notecine-test-tools'
npm install --prefix $testTools --no-save playwright
$env:NODE_PATH = Join-Path $testTools 'node_modules'
$env:PHP_BIN = 'C:\xampp\php\php.exe'
node tests/profile.integration.cjs
```

## Cobertura

- Coleções reais da fixture, posições não consecutivas de personagens e notas.
- Um único convite para adicionar obras; estados vazios sem slots artificiais.
- Pôsteres carregados, proporção dos cartões e navegação entre as cinco seções.
- Larguras de 320, 375, 768, 1024, 1440, 1920 e 2560 pixels, sem transbordamento.
- Temas claro/escuro, persistência do tema e preferência de movimento reduzido.
- Nome de usuário, nome de exibição e biografia após recarregar.
- Prévia/cancelamento, moldura, efeito, cor, fundo e enquadramento do banner.
- Upload de avatar e banner no editor de decoração.
- Inclusão, edição e remoção de personagens; inclusão e remoção de filmes.
- Marcador compartilhado: adicionar/remover, estado persistente e posição estável.
- Favoritos preservados após recarregar; remoção pela aba do perfil.
- Decoração persistente após logout/login.
- Administradores com mais de dez obras; limites 5/7/10 dos demais planos.
- Limite de personagens no servidor sem bloquear edição/remoção no limite.
- Controles exclusivos do dono, autorização administrativa e proteção de login.
- Cadastro, skeleton, estado de erro e recuperação com tentativa manual.
- Ausência de exceções JavaScript e erros no console no fluxo principal.

Resultados e capturas são gravados em `artifacts/profile/`. As imagens exibem
**uma conta de teste**, não uma alteração no perfil de um usuário existente.

## Arquivos da implementação

| Arquivo | Alteração |
| --- | --- |
| `perfil.html` | Nova estrutura, seções, formulários e acessibilidade dos modais. |
| `profile.css` | Layout responsivo, cartões, decoração, skeleton e temas. |
| `js/profile.js` | Lógica extraída do HTML; abas, gerenciamento e prévias. |
| `api.php`, `profile_schema.php` | Persistência dos novos campos, upload de avatar na decoração e limites dos planos. |
| `js/components.js`, `theme.css` | Marcador estável, remoção das animações do coração e do CSS antigo de largura do perfil. |
| `js/theme.js` | Restauração das cores ao voltar ao tema escuro. |
| `script.js` | Remoção dos corações também no fluxo legado de favoritos. |
| `filme.html`, `favoritos.html`, `ator.html` | Ícones e orientação de uso dos favoritos atualizados. |
| `favicon.svg` e páginas HTML | Ícone do site; eliminação da requisição de favicon inexistente. |
| `js/app.js` | Comentário atualizado para corresponder ao novo marcador. |
| `tests/`, `artifacts/profile/` | Suíte reproduzível, resultados e capturas verificadas. |

## Atualização do banco

`profile_schema.php` adiciona cinco campos à tabela `users`: `display_name`,
`banner_position_x`, `banner_position_y`, `banner_fit` e `profile_background`.
A atualização é idempotente, executada ao acessar/salvar o perfil, e requer a
permissão `ALTER`. Não substitui valores anteriores nem remove registros.

Na verificação local, os registros de todas as sete tabelas foram comparados
por hash antes/depois da atualização. Os 11 usuários, 14 filmes no perfil,
7 favoritos, 10 personagens e 1 crítica foram preservados.

## Limitações da verificação

Os testes visuais usam Chrome com emulação de viewport, não aparelhos físicos.
Firefox e Safari não foram executados. A API de catálogo e os pôsteres continuam
dependendo dos serviços externos existentes. O teste preserva esses endpoints
e verifica o carregamento dos pôsteres usados na captura, sem auditar todo o catálogo.
