# Note Cine

Projeto Integrador SENAI 2026. Plataforma de descoberta, avaliação e organização de filmes, séries e animes.

## Instalação local

1. Coloque o projeto em `htdocs/Note-Cine` no XAMPP.
2. Inicie Apache e MySQL.
3. Crie o banco `filmezim` e importe `db/filmezim.sql` pelo phpMyAdmin. O arquivo contém apenas a estrutura, sem contas reais.
4. Copie `js/config.local.example.js` para `js/config.local.js` e informe sua chave TMDB. Ela será usada pelo navegador; não use credenciais privadas de servidor.
5. Acesse `http://localhost/Note-Cine/` e cadastre uma conta.

## Tecnologias

HTML, CSS, JavaScript, PHP, MySQL/MariaDB e API TMDB.

## Funcionalidades

Cadastro e login, catálogo, busca, detalhes, avaliações, críticas, favoritos, perfil, personagens favoritos, temas e administração.

## Documentação

Consulte `README_FINAL.md`, `PROJETO_FINAL_RELATORIO.md` e `TESTING_SUITE.md`.
