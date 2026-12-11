/* Note Cine - Busca e Descoberta em Tempo Real Estilo Netflix */

function setupSearch() {
    const toggleBtn = document.getElementById('search-toggle-btn');
    const closeBtn = document.getElementById('search-close-btn');
    const searchView = document.getElementById('search-view');
    const mainWrapper = document.getElementById('main-content-wrapper');
    const input = document.getElementById('search-input');
    const clearBtn = document.getElementById('search-clear-btn');
    const resultsContainer = document.getElementById('search-results-container');
    const resultsGrid = document.getElementById('search-results-grid');
    const discoverySection = document.getElementById('search-discovery-section');
    const popularChipsContainer = document.getElementById('search-popular-chips');
    const discoveryCarouselsContainer = document.getElementById('search-discovery-carousels');

    const isNetflixStyle = !!(toggleBtn && searchView && mainWrapper);
    const results = isNetflixStyle ? resultsGrid : document.getElementById('search-results');

    if (!input || !results) return;

    let activeIndex = -1;
    let currentResults = [];
    let currentUsers = [];
    let currentQueryId = 0;
    let discoveryLoaded = false;

    // Alternar visibilidade do botão limpar
    function updateClearButton() {
        if (clearBtn) {
            clearBtn.style.display = input.value.trim().length > 0 ? 'flex' : 'none';
        }
    }

    if (clearBtn) {
        clearBtn.addEventListener('click', () => {
            input.value = '';
            updateClearButton();
            input.focus();
            showDiscoveryMode();
        });
    }

    function showDiscoveryMode() {
        if (isNetflixStyle) {
            if (resultsContainer) resultsContainer.style.display = 'none';
            if (discoverySection) discoverySection.style.display = 'block';
            results.innerHTML = '';
        } else {
            results.style.display = 'none';
            results.innerHTML = '';
        }
    }

    function showResultsMode() {
        if (isNetflixStyle) {
            if (resultsContainer) resultsContainer.style.display = 'block';
            if (discoverySection) discoverySection.style.display = 'none';
            results.style.display = 'grid';
        } else {
            results.style.display = 'block';
        }
    }

    // Carregar seções de descoberta recomendadas (Inspiradas na Netflix com dados TMDB)
    async function loadDiscoveryContent() {
        if (discoveryLoaded || !discoveryCarouselsContainer) return;
        discoveryLoaded = true;

        // Renderizar chips de buscas populares
        renderPopularChips();

        try {
            // Helpers de anime
            const isAnime = (item) => {
                const genres = item.genre_ids || (item.genres ? item.genres.map(g => g.id) : []);
                return genres.includes(16) && (item.original_language === 'ja' || (item.origin_country && item.origin_country.includes('JP')));
            };

            // Buscar dados em paralelo para velocidade máxima
            const [trendingData, popMoviesData, popSeriesData, animeData, topRatedData] = await Promise.all([
                tmdbFetch(buildUrl('/trending/all/week', { page: 1 })).catch(() => ({ results: [] })),
                tmdbFetch(buildUrl('/discover/movie', { page: 1, sort_by: 'popularity.desc' })).catch(() => ({ results: [] })),
                tmdbFetch(buildUrl('/discover/tv', { page: 1, sort_by: 'popularity.desc' })).catch(() => ({ results: [] })),
                tmdbFetch(buildUrl('/discover/tv', { page: 1, with_genres: 16, with_original_language: 'ja', with_keywords: '210024', sort_by: 'popularity.desc' })).catch(() => ({ results: [] })),
                tmdbFetch(buildUrl('/discover/movie', { page: 1, sort_by: 'vote_average.desc', 'vote_count.gte': 300 })).catch(() => ({ results: [] }))
            ]);

            discoveryCarouselsContainer.innerHTML = '';

            // 1. Em Alta (Filmes e Séries em alta)
            const trendingItems = (trendingData.results || []).filter(item => item.media_type === 'movie' || item.media_type === 'tv').slice(0, 16);
            if (trendingItems.length > 0) {
                await criarCarrosselFilmes(
                    discoveryCarouselsContainer,
                    'Em alta esta semana',
                    trendingItems,
                    'movie'
                );
            }

            // 2. Filmes Populares
            const popMovies = (popMoviesData.results || []).filter(item => !isAnime(item)).slice(0, 16);
            if (popMovies.length > 0) {
                await criarCarrosselFilmes(
                    discoveryCarouselsContainer,
                    'Filmes populares',
                    popMovies,
                    'movie'
                );
            }

            // 3. Séries Populares
            const popSeries = (popSeriesData.results || []).filter(item => !isAnime(item)).slice(0, 16);
            if (popSeries.length > 0) {
                await criarCarrosselFilmes(
                    discoveryCarouselsContainer,
                    'Séries populares',
                    popSeries,
                    'tv'
                );
            }

            // 4. Animes Populares
            const animes = (animeData.results || []).slice(0, 16);
            if (animes.length > 0) {
                await criarCarrosselFilmes(
                    discoveryCarouselsContainer,
                    'Animes populares',
                    animes,
                    'tv'
                );
            }

            // 5. Mais Bem Avaliados
            const topRated = (topRatedData.results || []).slice(0, 16);
            if (topRated.length > 0) {
                await criarCarrosselFilmes(
                    discoveryCarouselsContainer,
                    'Mais bem avaliados pelo público',
                    topRated,
                    'movie'
                );
            }

            // Inicializar carrosséis interativos
            if (typeof initCarousels === 'function') {
                initCarousels();
            }

        } catch (err) {
            console.error('Erro ao carregar conteúdo de descoberta:', err);
            if (discoveryCarouselsContainer) {
                discoveryCarouselsContainer.innerHTML = '<div style="text-align:center;padding:40px;color:var(--nc-grey);">Não foi possível carregar as sugestões. Você ainda pode pesquisar diretamente pelo campo acima.</div>';
            }
        }
    }

    // Renderiza chips interativos de pesquisas populares
    function renderPopularChips() {
        if (!popularChipsContainer) return;

        const popularKeywords = [
            'Stranger Things',
            'O Senhor dos Anéis',
            'Breaking Bad',
            'Naruto',
            'One Piece',
            'Batman',
            'Vingadores',
            'Interestelar',
            'Attack on Titan',
            'Spider-Man'
        ];

        popularChipsContainer.innerHTML = '';
        popularKeywords.forEach(keyword => {
            const chip = document.createElement('button');
            chip.type = 'button';
            chip.className = 'search-chip';
            chip.innerHTML = '<i class="fa-solid fa-magnifying-glass"></i> ' + escapeHtml(keyword);
            chip.addEventListener('click', () => {
                input.value = keyword;
                updateClearButton();
                input.focus();
                doSearch(keyword);
            });
            popularChipsContainer.appendChild(chip);
        });
    }

    if (isNetflixStyle) {
        toggleBtn.addEventListener('click', () => {
            mainWrapper.style.display = 'none';
            searchView.style.display = 'block';
            input.focus();
            updateClearButton();

            if (input.value.trim()) {
                doSearch(input.value);
            } else {
                showDiscoveryMode();
                loadDiscoveryContent();
            }
        });

        closeBtn.addEventListener('click', () => {
            searchView.style.display = 'none';
            mainWrapper.style.display = 'block';
        });
    }

    const doSearch = debounce(async (query) => {
        const q = query.trim();
        updateClearButton();

        if (q.length < 1) {
            showDiscoveryMode();
            return;
        }

        showResultsMode();
        const queryId = ++currentQueryId;

        if (isNetflixStyle) {
            results.innerHTML = createSkeletonCards(12);
        } else {
            results.innerHTML = '<div class="search-loading"><div class="search-skeleton"><div class="sk-img skeleton"></div><div class="sk-text"><div class="sk-line skeleton" style="height:14px;width:70%"></div><div class="sk-line skeleton" style="height:10px;width:40%"></div></div></div></div>';
        }

        try {
            const [tmdbData, usersData] = await Promise.all([
                tmdbFetch(buildUrl('/search/multi', { query: q })).catch(() => ({ results: [] })),
                fetch('api.php?action=search_users&query=' + encodeURIComponent(q))
                    .then(r => r.json())
                    .catch(() => ({ success: false, users: [] }))
            ]);

            if (queryId !== currentQueryId) return;

            currentResults = (tmdbData.results || [])
                .filter(r => r.type === 'filme' || r.type === 'serie' || r.type === 'anime' || r.media_type === 'movie' || r.media_type === 'tv' || r.media_type === 'person')
                .slice(0, isNetflixStyle ? 30 : 6);

            currentUsers = (usersData.users || []).slice(0, isNetflixStyle ? 12 : 3);
            activeIndex = -1;

            if (currentResults.length === 0 && currentUsers.length === 0) {
                if (isNetflixStyle) {
                    results.innerHTML = `
                        <div class="search-empty-state">
                            <i class="fa-solid fa-film"></i>
                            <h3>Nenhum resultado encontrado para "${escapeHtml(q)}"</h3>
                            <p>Tente buscar por outro título de filme, série, anime ou nome de usuário.</p>
                        </div>
                    `;
                } else {
                    results.innerHTML = '<div class="search-empty">Nenhum resultado encontrado.</div>';
                }
                return;
            }

            results.innerHTML = '';

            if (isNetflixStyle) {
                // Se houver usuários encontrados
                if (currentUsers.length > 0) {
                    const usersHeader = document.createElement('div');
                    usersHeader.className = 'search-results-header';
                    usersHeader.innerHTML = '<h2><i class="fa-solid fa-users" style="color:var(--nc-blue);"></i> Usuários encontrados</h2>';
                    results.appendChild(usersHeader);

                    currentUsers.forEach(user => {
                        const avatar = user.avatar_url || 'https://via.placeholder.com/200x300?text=' + encodeURIComponent((user.username || 'U').charAt(0).toUpperCase());
                        
                        const userCard = document.createElement('div');
                        userCard.className = 'movie-card search-user-item';
                        userCard.dataset.username = user.username;
                        userCard.style.cursor = 'pointer';
                        userCard.innerHTML = `
                            <div class="movie-card__poster-wrap">
                                <img class="movie-card__poster loaded" src="${escapeHtmlAttribute(avatar)}" alt="${escapeHtmlAttribute(user.username)}" style="object-fit: cover;">
                            </div>
                            <div class="movie-card__body">
                                <h3 class="movie-card__title">@${escapeHtml(user.username)}</h3>
                                <div class="movie-card__meta">
                                    <span class="meta-badge"><i class="fa-solid fa-film"></i> ${user.movie_count} Filmes</span>
                                </div>
                            </div>
                        `;
                        userCard.addEventListener('click', () => {
                            window.location.href = 'perfil.html?username=' + encodeURIComponent(user.username);
                        });
                        results.appendChild(userCard);
                    });
                }

                // Títulos encontrados (Filmes, Séries, Animes, Pessoas)
                if (currentResults.length > 0) {
                    const titlesHeader = document.createElement('div');
                    titlesHeader.className = 'search-results-header';
                    titlesHeader.innerHTML = '<h2><i class="fa-solid fa-clapperboard" style="color:var(--nc-blue);"></i> Títulos e conteúdos</h2>';
                    results.appendChild(titlesHeader);

                    currentResults.forEach((item, i) => {
                        if (item.media_type === 'tv') item.type = 'serie';
                        if (item.media_type === 'movie') item.type = 'filme';
                        
                        // Caso especial: pessoa / ator
                        if (item.media_type === 'person') {
                            const personCard = document.createElement('div');
                            personCard.className = 'movie-card search-person-item';
                            const photo = item.profile_path ? posterUrl(item.profile_path, 'w500') : 'https://via.placeholder.com/200x300?text=' + encodeURIComponent(item.name || 'Pessoa');
                            const knownFor = (item.known_for || []).map(k => k.title || k.name).filter(Boolean).slice(0, 2).join(', ');
                            personCard.innerHTML = `
                                <div class="movie-card__poster-wrap">
                                    <img class="movie-card__poster loaded" src="${escapeHtmlAttribute(photo)}" alt="${escapeHtmlAttribute(item.name || '')}" style="object-fit: cover;">
                                </div>
                                <div class="movie-card__body">
                                    <h3 class="movie-card__title">${escapeHtml(item.name || 'Pessoa')}</h3>
                                    <div class="movie-card__meta">
                                        <span class="meta-badge">Pessoa</span>
                                        ${knownFor ? `<span class="meta-badge" title="${escapeHtmlAttribute(knownFor)}">${escapeHtml(knownFor)}</span>` : ''}
                                    </div>
                                </div>
                            `;
                            results.appendChild(personCard);
                            return;
                        }

                        const card = createMovieCard(item, i);
                        results.appendChild(card);
                    });
                }
            } else {
                // Layout Antigo
                let html = '';
                if (currentResults.length > 0) {
                    html += '<div class="search-section"><div class="search-section-title">Resultados</div>';
                    currentResults.forEach(item => {
                        const title = item.title || item.name || 'Sem título';
                        const poster = posterUrl(item.poster_path, 'w342');
                        const rating = item.vote_average ? item.vote_average.toFixed(1) : 'N/A';
                        const year = extractYear(item.release_date || item.first_air_date) || '';
                        let displayType = item.type === 'serie' ? 'Série' : item.type === 'anime' ? 'Anime' : 'Filme';
                        const yearStr = year ? ' &bull; ' + year : '';
                        html += '<div class="search-item search-movie-item" data-type="' + escapeHtml(item.type) + '" data-id="' + escapeHtml(String(item.id)) + '">'
                              + '<img src="' + escapeHtmlAttribute(poster) + '" alt="' + escapeHtmlAttribute(title) + '" loading="lazy">'
                              + '<div class="search-item-info"><h5>' + escapeHtml(title) + '</h5>'
                              + '<span>&#9733; ' + escapeHtml(rating) + yearStr + ' &bull; ' + displayType + '</span></div></div>';
                    });
                    html += '</div>';
                }

                if (currentUsers.length > 0) {
                    html += '<div class="search-section"><div class="search-section-title">Usuários</div>';
                    currentUsers.forEach(user => {
                        const avatar = user.avatar_url || 'https://via.placeholder.com/44x44?text=' + encodeURIComponent((user.username || 'U').charAt(0).toUpperCase());
                        const filmLabel = user.movie_count === 1 ? 'filme' : 'filmes';
                        const favLabel = user.fav_count === 1 ? 'favorito' : 'favoritos';
                        html += '<div class="search-item search-user-item" data-username="' + escapeHtmlAttribute(user.username) + '">'
                              + '<img src="' + escapeHtmlAttribute(avatar) + '" alt="' + escapeHtmlAttribute(user.username) + '" loading="lazy" class="search-user-avatar">'
                              + '<div class="search-item-info"><h5>@' + escapeHtml(user.username) + '</h5>'
                              + '<span class="search-user-stats">' + user.movie_count + ' ' + filmLabel + ' &middot; ' + user.fav_count + ' ' + favLabel + '</span></div></div>';
                    });
                    html += '</div>';
                }
                
                results.innerHTML = html;

                results.querySelectorAll('.search-movie-item').forEach(el => {
                    el.addEventListener('click', () => {
                        results.style.display = 'none';
                        input.value = '';
                        openMovieDetails(el.dataset.id, el.dataset.type);
                    });
                });

                results.querySelectorAll('.search-user-item').forEach(el => {
                    el.addEventListener('click', () => {
                        results.style.display = 'none';
                        input.value = '';
                        window.location.href = 'perfil.html?username=' + encodeURIComponent(el.dataset.username);
                    });
                });
            }

        } catch (err) {
            console.error('Search error:', err);
            results.innerHTML = isNetflixStyle 
                ? '<div class="search-empty-state"><i class="fa-solid fa-triangle-exclamation"></i><h3>Erro ao buscar</h3><p>Não foi possível carregar os resultados da pesquisa. Verifique sua conexão e tente novamente.</p></div>'
                : '<div class="search-empty">Erro ao buscar. Tente novamente.</div>';
        }
    }, 200);

    input.addEventListener('input', (e) => doSearch(e.target.value));

    input.addEventListener('keydown', (e) => {
        if (isNetflixStyle) {
            if (e.key === 'Escape') closeBtn.click();
            if (e.key === 'Enter') {
                e.preventDefault();
                if (input.value.trim()) doSearch(input.value);
            }
        } else {
            const items = results.querySelectorAll('.search-item');
            if (!items.length || results.style.display === 'none') return;
            if (e.key === 'ArrowDown') {
                e.preventDefault();
                activeIndex = Math.min(activeIndex + 1, items.length - 1);
                updateFocus(items);
            } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                activeIndex = Math.max(activeIndex - 1, 0);
                updateFocus(items);
            } else if (e.key === 'Enter' && activeIndex >= 0) {
                e.preventDefault();
                items[activeIndex].click();
            } else if (e.key === 'Escape') {
                results.style.display = 'none';
                input.blur();
            }
        }
    });

    function updateFocus(items) {
        items.forEach((el, i) => el.classList.toggle('focused', i === activeIndex));
        if (items[activeIndex]) {
            items[activeIndex].scrollIntoView({ block: 'nearest' });
        }
    }

    if (!isNetflixStyle) {
        document.addEventListener('click', (e) => {
            if (!input.contains(e.target) && !results.contains(e.target)) {
                results.style.display = 'none';
            }
        });
        input.addEventListener('focus', () => {
            if ((currentResults.length || currentUsers.length) && input.value.trim()) {
                results.style.display = 'block';
            }
        });
    }

    if (typeof setupSearch._initialized === 'undefined') {
        setupSearch._initialized = true;
    }
}
