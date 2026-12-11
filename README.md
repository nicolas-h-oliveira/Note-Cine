# Note Cine

Projeto Integrador SENAI 2026 — plataforma para descobrir, avaliar e organizar filmes, séries e animes.

## Funcionalidades

- Cadastro e autenticação de usuários.
- Catálogo e pesquisa de títulos utilizando a API do TMDB.
- Detalhes de produções, elenco, notas e críticas.
- Favoritos, coleções e personagens favoritos no perfil.
- Personalização do perfil e temas claro e escuro.
- Área administrativa.

## Tecnologias

HTML, CSS, JavaScript, PHP, MySQL/MariaDB e API do TMDB.

## Instalação local

1. Coloque a pasta do projeto em `htdocs` do XAMPP.
2. Inicie Apache e MySQL.
3. Crie o banco `filmezim` no phpMyAdmin e importe `db/filmezim.sql` (estrutura sem dados pessoais).
4. Copie `js/config.local.example.js` para `js/config.local.js` e configure sua própria chave de API do TMDB.
5. Abra o projeto em `http://localhost/Note-Cine/` e cadastre uma conta de teste.

A configuração padrão utiliza o banco local `filmezim`. Não publique credenciais, dados reais de usuários ou arquivos de configuração local.

## Status

Documentação inicial publicada. O código atualizado será adicionado em seguida pelo responsável pelo projeto.
