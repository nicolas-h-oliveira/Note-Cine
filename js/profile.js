let currentUser = null;
let targetUser = '';
let isOwnProfile = true;
let profileUserId = null;

let localProfileData = null;
let profileRatingMap = new Map();
let selectedFrame = 'none';
let selectedEffect = 'none';
let selectedAccent = '#3B82F6';

const ACCENTS = [
    { name: 'Azul Padrão', value: '#3B82F6' },
    { name: 'Roxo Nitro', value: '#5865F2' },
    { name: 'Dourado Premium', value: '#F5C542' },
    { name: 'Rosa Neon', value: '#FF007F' },
    { name: 'Verde Esmeralda', value: '#10B981' },
    { name: 'Carmesim', value: '#EF4444' },
    { name: 'Turquesa', value: '#06B6D4' }
];

document.addEventListener('DOMContentLoaded', async () => {
    currentUser = requireAuth();
    if (!currentUser) return;
    await syncSession();
    currentUser = getSessionUser();
    if (!currentUser) return;

    // Inicializa o botão de alternar tema
    const themeToggleBtn = document.getElementById('theme-toggle');
    if (themeToggleBtn) {
        function updateThemeIcon() {
            const currentTheme = ThemeManager.getEffectiveTheme();
            const icon = themeToggleBtn.querySelector('i');
            icon.className = currentTheme === 'dark' ? 'fa-solid fa-moon' : 'fa-solid fa-sun';
        }
        themeToggleBtn.addEventListener('click', () => {
            ThemeManager.toggleTheme();
            updateThemeIcon();
        });
        window.addEventListener('themechange', updateThemeIcon);
        updateThemeIcon();
    }

    const urlParams = new URLSearchParams(window.location.search);
    targetUser = urlParams.get('username') || '';

    if (!targetUser || targetUser.toLowerCase() === currentUser.username.toLowerCase()) {
        isOwnProfile = true;
        targetUser = currentUser.username;
    } else {
        isOwnProfile = false;
    }

    initProfileNavigation();
    await loadProfileData();
});

// Retorna todos os filmes/favoritos sem ocultar nada
function filterProfileMoviesOnly(rawMovies) {
    if (!Array.isArray(rawMovies)) return [];
    return rawMovies;
}

function setProfilePageState(state, errorMsg = '') {
    const loadingEl = document.getElementById('profile-loading-state');
    const errorEl = document.getElementById('profile-error-state');
    const contentEl = document.getElementById('profile-content-wrap');

    if (state === 'loading') {
        if (loadingEl) loadingEl.style.display = 'flex';
        if (errorEl) errorEl.style.display = 'none';
        if (contentEl) contentEl.style.display = 'none';
    } else if (state === 'ready') {
        if (loadingEl) loadingEl.style.display = 'none';
        if (errorEl) errorEl.style.display = 'none';
        if (contentEl) contentEl.style.display = 'block';
    } else if (state === 'error') {
        if (loadingEl) loadingEl.style.display = 'none';
        if (errorEl) {
            errorEl.style.display = 'flex';
            if (errorMsg) {
                const msgEl = document.getElementById('profile-error-msg');
                if (msgEl) msgEl.innerText = errorMsg;
            }
        }
        if (contentEl) contentEl.style.display = 'none';
    }
}

async function loadProfileData() {
    const initialLoad = !localProfileData;
    if (initialLoad) setProfilePageState('loading');
    document.getElementById('profile-content-wrap').setAttribute('aria-busy', 'true');
    try {
        const res = await fetch(`api.php?action=get_profile_data&username=${encodeURIComponent(targetUser)}`);
        if (!res.ok) {
            throw new Error(`Falha na resposta do servidor (HTTP ${res.status})`);
        }
        const data = await res.json();

        if (!data.success) {
            setProfilePageState('error', data.message || 'Usuário não encontrado.');
            showToast(data.message, 'error');
            return;
        }

        localProfileData = data;
        profileRatingMap = profileRatings();
        profileUserId = data.user.id;
        isOwnProfile = String(profileUserId) === String(currentUser.id);
        if (isOwnProfile) {
            currentUser = {...currentUser, ...data.user};
            localStorage.setItem(NOTE_CINE.STORAGE_USER, JSON.stringify(currentUser));
        }

        // =================================================================
        // BUSCA OBRIGATÓRIA DA API DO SERVIDOR (BANCO DE DADOS REAL)
        // =================================================================
        let serverMovies = [];
        if (Array.isArray(data.top_movies)) {
            serverMovies = data.top_movies;
        }
        localProfileData.movies = serverMovies;
        // =================================================================

        const displayUsername = data.user.username || 'Usuário';
        document.getElementById('user-name').innerText = data.user.display_name || displayUsername;
        document.getElementById('user-handle').textContent = `@${displayUsername}`;
        document.getElementById('user-membership').textContent = `Membro desde ${formatProfileDate(data.user.created_at)}`;
        document.title = `${displayUsername} — Note Cine`;

        const role = data.user.role || 'user';
        const roleBadge = document.getElementById('user-role');
        roleBadge.innerText = NoteCinePlans.getPlan(role).label;
        roleBadge.title = NoteCinePlans.roleBadgeText(role);
        roleBadge.className = `role-badge role-${role === 'admin' ? 'admin' : (role === 'cinefilo' ? 'gold' : 'user')}`;

        document.getElementById('user-bio').innerText = data.user.bio || "Ainda não há uma biografia cadastrada.";

        const avatarEl = document.getElementById('user-avatar');
        if (data.user.avatar_url) {
            avatarEl.innerText = '';
            avatarEl.style.backgroundImage = `url(${data.user.avatar_url})`;
        } else {
            avatarEl.innerText = profileInitials(data.user.display_name || displayUsername);
            avatarEl.style.backgroundImage = '';
        }

        const bannerEl = document.getElementById('profile-banner');
        applyBannerLayout(bannerEl, data.user);
        if (data.user.banner_url) {
            bannerEl.style.backgroundImage = `url(${data.user.banner_url})`;
            bannerEl.classList.remove('no-banner');
            bannerEl.classList.add('has-banner');
        } else {
            bannerEl.style.backgroundImage = '';
            bannerEl.classList.remove('has-banner');
            bannerEl.classList.add('no-banner');
        }

        const frameEl = document.getElementById('avatar-frame-wrap');
        frameEl.className = 'avatar-frame-wrap';
        if (data.user.avatar_frame && data.user.avatar_frame !== 'none') {
            frameEl.classList.add(`frame-${data.user.avatar_frame}`);
        }

        const effectEl = document.getElementById('avatar-effect');
        effectEl.className = 'avatar-effect';
        if (data.user.profile_effect && data.user.profile_effect !== 'none') {
            effectEl.classList.add(`effect-${data.user.profile_effect}`);
        }

        const hero = document.getElementById('profile-hero');
        hero.style.setProperty('--accent', data.user.accent_color || '#3B82F6');
        document.body.style.setProperty('--profile-accent', data.user.accent_color || '#3B82F6');
        document.body.dataset.profileBackground = data.user.profile_background || 'midnight';

        const isPremium = (role === 'cinefilo' || role === 'vip' || role === 'admin' || role === 'nitro');
        if (isOwnProfile) {
            document.getElementById('profile-action-buttons').style.display = 'flex';
            document.getElementById('admin-link').style.display = currentUser.role === 'admin' ? 'inline-flex' : 'none';
            if (isPremium) {
                document.getElementById('btn-decor').style.display = 'inline-flex';
                document.getElementById('premium-upsell').style.display = 'none';
            } else {
                document.getElementById('btn-decor').style.display = 'none';
                document.getElementById('premium-upsell').style.display = 'flex';
            }
        } else {
            document.getElementById('profile-action-buttons').style.display = 'none';
            document.getElementById('premium-upsell').style.display = 'none';
        }

        const userBtn = document.getElementById('user-avatar-btn');
        userBtn.textContent = currentUser.avatar_url ? '' : profileInitials(currentUser.username);
        userBtn.style.backgroundImage = currentUser.avatar_url ? `url(${JSON.stringify(currentUser.avatar_url)})` : '';
        await renderStatsAndFavorites();
        await renderMoviesGrid();
        renderCharactersGrid();
        renderReviews();
        renderProfileFavorites();
        updateProfileTabCounts();
        selectProfileTab(activeProfileTab, false);

        setProfilePageState('ready');
        document.getElementById('profile-content-wrap').setAttribute('aria-busy', 'false');
    } catch (e) {
        console.error('Erro ao carregar perfil:', e);
        if (initialLoad) setProfilePageState('error', 'Ocorreu um erro ao carregar os dados do perfil. Verifique sua conexão e tente novamente.');
        else showToast('Não foi possível atualizar o perfil. Tente novamente.', 'error');
    } finally {
        document.getElementById('profile-content-wrap').setAttribute('aria-busy', 'false');
    }
}

async function renderStatsAndFavorites() {
    const rawMovies = localProfileData.movies || [];
    const profileMovies = filterProfileMoviesOnly(rawMovies);

    document.getElementById('stat-movies-count').innerText = profileMovies.length;

    const reviews = localProfileData.reviews || [];
    document.getElementById('stat-reviews-count').innerText = reviews.length;

    const ratings = profileRatingMap;
    document.getElementById('stat-rating-avg').textContent = ratings.size
        ? (Array.from(ratings.values()).reduce((sum, n) => sum + n, 0) / ratings.size).toFixed(1) : '—';
    document.getElementById('stat-joined-date').textContent = formatProfileDate(localProfileData.user.created_at);

    const plan = NoteCinePlans.getPlan(localProfileData.user.role);
    document.getElementById('stat-plan-name').innerText = plan.label;
}

function renderMoviesGrid() {
    const grid = document.getElementById('movies-grid');
    grid.replaceChildren();
    const movies = [...(localProfileData.movies || [])].sort((a, b) => Number(a.slot_position) - Number(b.slot_position));
    const plan = NoteCinePlans.getPlan(localProfileData.user.role);
    document.getElementById('movies-capacity').textContent = plan.unlimited ? `${movies.length} obras · sem limite` : `${movies.length} de ${plan.maxSlots}`;
    movies.forEach((movie, index) => {
        const card = createProfileFilm(movie, 'profile');
        if (index >= 6) card.dataset.overviewOverflow = 'true';
        grid.append(card);
    });
    const canAdd = isOwnProfile && NoteCinePlans.canAddMore(localProfileData.user.role, movies.length);
    if (!movies.length) grid.append(profileEmptyState('clapperboard', 'Toda coleção começa com uma história.', 'Escolha as obras que merecem um lugar no seu perfil.', canAdd ? 'Escolher um filme' : '', () => location.href = 'index.html'));
    else if (canAdd) grid.append(profileAddCard('Adicionar filme', 'Encontre sua próxima história', () => location.href = 'index.html'));
}

function renderCharactersGrid() {
    const grid = document.getElementById('characters-grid');
    grid.replaceChildren();
    const characters = [...(localProfileData.top_characters || [])].sort((a, b) => Number(a.slot_position) - Number(b.slot_position));
    characters.forEach((char, index) => {
        const card = document.createElement('article');
        card.className = 'profile-character';
        if (index >= 4) card.dataset.overviewOverflow = 'true';
        const portrait = document.createElement('div');
        portrait.className = 'character-portrait';
        portrait.append(profileImage(char.image_url, char.character_name));
        const info = document.createElement('div');
        info.className = 'character-copy';
        const name = document.createElement('h3'); name.textContent = char.character_name;
        const origin = document.createElement('p'); origin.textContent = char.work_origin || 'Origem não informada';
        info.append(name, origin);
        card.append(portrait, info);
        if (isOwnProfile) {
            const edit = document.createElement('button');
            edit.className = 'character-edit';
            edit.innerHTML = '<i class="fa-solid fa-pen" aria-hidden="true"></i><span>Editar</span>';
            edit.setAttribute('aria-label', `Editar ou remover ${char.character_name}`);
            edit.title = 'Trocar imagem, editar ou remover personagem';
            edit.onclick = () => openCharModal(Number(char.slot_position), char);
            card.append(edit);
        }
        grid.append(card);
    });
    const canAdd = isOwnProfile && NoteCinePlans.canAddMore(localProfileData.user.role, characters.length);
    const occupied = new Set(characters.map(c => Number(c.slot_position)));
    let nextSlot = 0;
    while (occupied.has(nextSlot)) nextSlot++;
    if (!characters.length) grid.append(profileEmptyState('masks-theater', 'Personagens que ficam com você.', 'Reúna aqui os seus favoritos do cinema, das séries e dos animes.', canAdd ? 'Adicionar personagem' : '', () => openCharModal(nextSlot)));
    else if (canAdd) grid.append(profileAddCard('Adicionar personagem', 'Mais um nome memorável', () => openCharModal(nextSlot)));
}

function renderReviews() {
    const list = document.getElementById('profile-reviews-list');
    list.replaceChildren();
    const reviews = localProfileData.reviews || [];
    if (!reviews.length) {
        list.append(profileEmptyState('message', 'O próximo olhar pode ser o seu.', 'As críticas publicadas nas páginas das obras aparecem aqui.', isOwnProfile ? 'Explorar títulos' : '', () => location.href = 'index.html'));
        return;
    }
    reviews.forEach((review, index) => {
        const card = document.createElement('article');
        card.className = 'profile-review';
        if (index >= 2) card.dataset.overviewOverflow = 'true';
        const movie = [...(localProfileData.movies || []), ...(localProfileData.favorites || [])].find(m => profileMovieKey(m) === review.movie_id);
        const rating = review.rating === null ? 'Sem nota' : `${Number(review.rating).toFixed(1)} / 10`;
        card.innerHTML = `<div class="profile-review-top"><a href="${esc(profileMovieHref({movie_id: review.movie_id}))}">${esc(movie?.title || 'Ver obra e discussão')} <i class="fa-solid fa-arrow-up-right-from-square" aria-hidden="true"></i></a><span><i class="fa-solid fa-star" aria-hidden="true"></i> ${esc(rating)}</span></div><h3>${esc(review.title)}</h3><p>${esc(review.review_text)}</p><time>${esc(formatProfileDate(review.created_at, true))}</time>`;
        list.append(card);
    });
}

function renderProfileFavorites() {
    const grid = document.getElementById('profile-favorites-grid');
    grid.replaceChildren();
    const favorites = localProfileData.favorites || [];
    favorites.forEach(movie => grid.append(createProfileFilm(movie, 'favorite')));
    if (!favorites.length) grid.append(profileEmptyState('bookmark', 'Guarde o que vale rever.', 'Use o marcador nas obras para montar esta coleção.', isOwnProfile ? 'Explorar títulos' : '', () => location.href = 'index.html'));
}

function profileMovieKey(movie) {
    const raw = String(movie.movie_id || movie.id || '');
    return raw.includes(':') ? raw : `${movie.media_type || 'movie'}:${raw}`;
}

function profileMovieHref(movie) {
    const [type, id] = profileMovieKey(movie).split(':');
    return `filme.html?id=${encodeURIComponent(id)}&type=${type === 'tv' ? 'tv' : 'movie'}`;
}

function profileRatings() {
    const ratings = new Map();
    // Reviews are newest first; an explicit standalone rating takes precedence.
    for (const item of [...(localProfileData.ratings || []), ...(localProfileData.reviews || [])]) {
        if (item.rating !== null && item.rating !== '' && Number.isFinite(Number(item.rating)) && !ratings.has(item.movie_id)) ratings.set(item.movie_id, Number(item.rating));
    }
    return ratings;
}

function profileImage(url, title) {
    const img = document.createElement('img');
    img.alt = title || ''; img.loading = 'lazy'; img.decoding = 'async';
    const fallback = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="500" height="750"><rect width="100%" height="100%" fill="#182333"/><text x="50%" y="50%" text-anchor="middle" fill="#8fa8c1" font-family="sans-serif" font-size="24">Note Cine</text></svg>');
    img.src = url || fallback;
    img.onerror = () => { img.onerror = null; img.src = fallback; };
    return img;
}

function createProfileFilm(movie, collection) {
    const card = document.createElement('article');
    card.className = 'profile-film';
    const key = profileMovieKey(movie);
    const link = document.createElement('a');
    link.className = 'profile-film-link';
    link.href = profileMovieHref(movie);
    link.append(profileImage(normalizePosterUrl(movie), movie.title));
    const copy = document.createElement('div'); copy.className = 'profile-film-copy';
    const title = document.createElement('h3'); title.textContent = movie.title || 'Sem título';
    const extra = document.createElement('span'); extra.className = 'profile-film-extra';
    extra.textContent = `${key.startsWith('tv:') ? 'Série / anime' : 'Filme'} · Ver detalhes`;
    copy.append(title, extra); link.append(copy);
    card.append(link);
    const rating = profileRatingMap.get(key);
    if (rating !== undefined) {
        const badge = document.createElement('span'); badge.className = 'profile-film-rating';
        badge.innerHTML = `<i class="fa-solid fa-star" aria-hidden="true"></i> ${rating.toFixed(1)}`;
        badge.title = 'Avaliação deste usuário'; card.append(badge);
    }
    if (isOwnProfile) {
        const remove = document.createElement('button'); remove.className = 'profile-film-remove';
        remove.innerHTML = `<i class="fa-solid fa-${collection === 'favorite' ? 'bookmark' : 'xmark'}" aria-hidden="true"></i>`;
        const label = collection === 'favorite' ? 'Remover dos favoritos' : 'Remover do perfil';
        remove.title = label; remove.setAttribute('aria-label', `${label}: ${movie.title}`);
        remove.onclick = async () => {
            remove.disabled = true;
            try {
                const body = new FormData();
                body.append('action', collection === 'favorite' ? 'toggle_favorite' : 'remove_top_movie');
                body.append('movie_id', key); body.append('title', movie.title || '');
                body.append('poster_url', movie.poster_url || '');
                const response = await fetch('api.php', {method: 'POST', body});
                const result = await response.json();
                if (!result.success) throw new Error(result.message || 'Não foi possível remover.');
                if (!matchMedia('(prefers-reduced-motion: reduce)').matches) await card.animate([{opacity: 1}, {opacity: 0, transform: 'scale(.97)'}], {duration: 160}).finished;
                await loadProfileData();
                document.querySelector(`.profile-tabs [data-tab="${activeProfileTab}"]`)?.focus({preventScroll: true});
                showToast(result.message || 'Coleção atualizada.');
            } catch (error) { showToast(error.message || 'Erro de conexão. Tente novamente.', 'error'); }
            finally { remove.disabled = false; }
        };
        card.append(remove);
    }
    return card;
}

function profileAddCard(title, subtitle, action) {
    const button = document.createElement('button'); button.type = 'button'; button.className = 'profile-add';
    button.innerHTML = `<i class="fa-solid fa-plus" aria-hidden="true"></i><strong>${esc(title)}</strong><span>${esc(subtitle)}</span>`;
    button.onclick = action;
    return button;
}

function profileEmptyState(icon, title, description, label, action) {
    const state = document.createElement('div'); state.className = 'profile-empty';
    state.innerHTML = `<span class="empty-symbol"><i class="fa-solid fa-${icon}" aria-hidden="true"></i></span><div><h3>${esc(title)}</h3><p>${esc(description)}</p></div>`;
    if (label) { const button = document.createElement('button'); button.className = 'profile-button'; button.textContent = label; button.onclick = action; state.append(button); }
    return state;
}

let activeProfileTab = 'overview';
function initProfileNavigation() {
    const hashTab = location.hash.slice(1);
    if (['overview', 'movies', 'characters', 'reviews', 'favorites'].includes(hashTab)) activeProfileTab = hashTab;
    document.querySelectorAll('[data-tab], [data-show-tab]').forEach(button => button.addEventListener('click', () => selectProfileTab(button.dataset.tab || button.dataset.showTab)));
    window.addEventListener('hashchange', () => selectProfileTab(location.hash.slice(1), false));
}

function selectProfileTab(tab, updateUrl = true) {
    if (!['overview', 'movies', 'characters', 'reviews', 'favorites'].includes(tab)) tab = 'overview';
    activeProfileTab = tab;
    document.getElementById('profile-sections').dataset.view = tab;
    document.querySelectorAll('[data-tab]').forEach(button => {
        button.classList.toggle('is-active', button.dataset.tab === tab);
        button.setAttribute('aria-pressed', String(button.dataset.tab === tab));
    });
    document.querySelectorAll('[data-section]').forEach(section => {
        section.hidden = tab === 'overview' ? section.dataset.section === 'favorites' : section.dataset.section !== tab;
    });
    if (updateUrl) history.replaceState(null, '', `${location.pathname}${location.search}#${tab}`);
}

function updateProfileTabCounts() {
    for (const [tab, key] of Object.entries({movies:'movies', characters:'top_characters', reviews:'reviews', favorites:'favorites'})) {
        document.getElementById(`tab-${tab}-count`).textContent = (localProfileData[key] || []).length;
    }
    document.querySelector('[data-show-tab="movies"]').hidden = (localProfileData.movies || []).length <= 4;
    document.querySelector('[data-show-tab="characters"]').hidden = (localProfileData.top_characters || []).length <= 2;
    document.querySelector('[data-show-tab="reviews"]').hidden = (localProfileData.reviews || []).length <= 2;
}

function formatProfileDate(value, full = false) {
    const date = new Date(String(value || '').replace(' ', 'T'));
    return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString('pt-BR', full ? {day:'numeric', month:'short', year:'numeric'} : {month:'short', year:'numeric'});
}

function profileInitials(name) { return String(name || 'U').trim().split(/\s+/).slice(0, 2).map(part => Array.from(part)[0]).join('').toUpperCase(); }

function applyBannerLayout(element, user) {
    element.style.backgroundPosition = `${Number(user.banner_position_x ?? 50)}% ${Number(user.banner_position_y ?? 50)}%`;
    element.style.backgroundSize = user.banner_fit === 'contain' ? 'contain' : 'cover';
}

function esc(str) {
    return String(str ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/* ---------- EDITAR PERFIL BÁSICO ---------- */
function openProfileModal() {
    if (!localProfileData || !localProfileData.user) return;
    const user = localProfileData.user;
    document.getElementById('edit-display-name').value = user.display_name || '';

    const usernameInput = document.getElementById('edit-username');
    if (usernameInput) usernameInput.value = user.username || '';

    const bioInput = document.getElementById('edit-bio');
    if (bioInput) bioInput.value = user.bio || '';

    const previewEl = document.getElementById('edit-avatar-preview');
    if (previewEl) {
        if (user.avatar_url) {
            previewEl.innerText = '';
            previewEl.style.backgroundImage = `url(${user.avatar_url})`;
        } else {
            previewEl.innerText = (user.username || 'U').charAt(0).toUpperCase();
            previewEl.style.backgroundImage = '';
        }
    }

    const avatarFileInput = document.getElementById('edit-avatar');
    if (avatarFileInput) avatarFileInput.value = '';

    showProfileModal('modal-profile');
}

function previewEditAvatar(input) {
    const previewEl = document.getElementById('edit-avatar-preview');
    if (!previewEl) return;
    if (input.files && input.files[0]) {
        const reader = new FileReader();
        reader.onload = (e) => {
            previewEl.innerText = '';
            previewEl.style.backgroundImage = `url(${e.target.result})`;
        };
        reader.readAsDataURL(input.files[0]);
    }
}

async function saveProfile() {
    const btn = document.getElementById('btn-save-profile');
    const btnText = document.getElementById('btn-save-profile-text');
    if (btn?.disabled) return;
    if (btn) { btn.disabled = true; btn.classList.add('loading'); }
    if (btnText) btnText.textContent = "Salvando...";

    const usernameInput = document.getElementById('edit-username');
    const newUsername = usernameInput ? usernameInput.value.trim() : '';
    const bio = document.getElementById('edit-bio').value.trim();
    const avatarInput = document.getElementById('edit-avatar');

    const formData = new FormData();
    formData.append('action', 'save_profile');
    if (newUsername) {
        formData.append('username', newUsername);
        formData.append('name', newUsername);
    }
    formData.append('bio', bio);
    formData.append('display_name', document.getElementById('edit-display-name').value.trim());
    if (avatarInput.files && avatarInput.files[0]) {
        formData.append('avatar', avatarInput.files[0]);
    }

    try {
        const res = await fetch('api.php', { method: 'POST', body: formData });
        const data = await res.json();
        if (data.success) {
            showToast('Perfil atualizado com sucesso!');
            closeModals();

            // Atualiza local session se o username mudou
            if (data.user) {
                const sess = getSessionUser();
                if (sess && sess.id === data.user.id) {
                    localStorage.setItem(NOTE_CINE.STORAGE_USER, JSON.stringify(data.user));
                    currentUser = data.user;
                }
                if (isOwnProfile && newUsername && newUsername !== targetUser) {
                    targetUser = newUsername;
                    const newUrl = `${window.location.pathname}?username=${encodeURIComponent(newUsername)}`;
                    window.history.replaceState({}, '', newUrl);
                }
            }

            await loadProfileData();
        } else {
            showToast(data.message || 'Erro ao atualizar perfil.', 'error');
        }
    } catch (e) {
        console.error(e);
        showToast('Erro ao salvar dados.', 'error');
    } finally {
        if (btn) { btn.disabled = false; btn.classList.remove('loading'); }
        if (btnText) btnText.textContent = "Salvar Perfil";
    }
}

/* ---------- DECORAR PERFIL ---------- */
function openDecorModal() {
    const dbDecor = localProfileData.user;
    document.getElementById('decor-banner').value = '';
    document.getElementById('decor-avatar-file').value = '';
    document.getElementById('decor-banner-x').value = dbDecor.banner_position_x ?? 50;
    document.getElementById('decor-banner-y').value = dbDecor.banner_position_y ?? 50;
    document.getElementById('decor-banner-fit').value = dbDecor.banner_fit || 'cover';
    document.getElementById('decor-background').value = dbDecor.profile_background || 'midnight';
    selectedFrame = dbDecor.avatar_frame || 'none';
    selectedEffect = dbDecor.profile_effect || 'none';
    selectedAccent = dbDecor.accent_color || '#3B82F6';

    const liveAvatar = document.getElementById('preview-live-avatar');
    const liveUsername = document.getElementById('preview-live-username');
    const liveRole = document.getElementById('preview-live-role');

    liveUsername.textContent = dbDecor.display_name || dbDecor.username;
    liveRole.textContent = NoteCinePlans.getPlan(dbDecor.role).label;

    if (dbDecor.avatar_url) {
        liveAvatar.textContent = '';
        liveAvatar.style.backgroundImage = `url(${dbDecor.avatar_url})`;
    } else {
        liveAvatar.textContent = dbDecor.username.charAt(0).toUpperCase();
        liveAvatar.style.backgroundImage = '';
    }

    const liveBanner = document.getElementById('preview-live-banner');
    if (dbDecor.banner_url) {
        liveBanner.style.backgroundImage = `url(${dbDecor.banner_url})`;
    } else {
        liveBanner.style.backgroundImage = '';
    }

    document.getElementById('banner-file-name').textContent = "Nenhum arquivo selecionado";
    document.getElementById('avatar-file-name').textContent = "Nenhum arquivo selecionado";

    renderAccentSwatches();
    updateDecorSelections();
    updateLivePreview();

    showProfileModal('modal-decor');
}

function renderAccentSwatches() {
    const container = document.getElementById('accent-options');
    container.innerHTML = ACCENTS.map(a => `
        <button type="button" class="accent-swatch-premium-btn ${selectedAccent === a.value ? 'is-selected' : ''}"
            style="background:${a.value};" data-accent="${a.value}" title="${a.name}" onclick="selectAccentColor('${a.value}')"></button>
    `).join('');
}

function selectAccentColor(color) {
    selectedAccent = color;
    document.querySelectorAll('#accent-options .accent-swatch-premium-btn').forEach(btn => {
        btn.classList.toggle('is-selected', btn.dataset.accent === color);
    });
    updateLivePreview();
}

function updateDecorSelections() {
    document.querySelectorAll('#frame-options .decor-card-option').forEach(btn => {
        btn.classList.toggle('is-selected', btn.dataset.frame === selectedFrame);
        btn.onclick = () => {
            selectedFrame = btn.dataset.frame;
            updateDecorSelections();
            updateLivePreview();
        };
    });

    document.querySelectorAll('#effect-options .decor-card-option').forEach(btn => {
        btn.classList.toggle('is-selected', btn.dataset.effect === selectedEffect);
        btn.onclick = () => {
            selectedEffect = btn.dataset.effect;
            updateDecorSelections();
            updateLivePreview();
        };
    });
}

function updateLivePreview() {
    const liveFrameWrap = document.getElementById('preview-live-frame-wrap');
    liveFrameWrap.className = 'avatar-frame-wrap';
    if (selectedFrame !== 'none') {
        liveFrameWrap.classList.add(`frame-${selectedFrame}`);
    }

    const liveEffect = document.getElementById('preview-live-effect');
    liveEffect.className = 'avatar-effect';
    if (selectedEffect !== 'none') {
        liveEffect.classList.add(`effect-${selectedEffect}`);
    }

    const liveCard = document.getElementById('decor-live-card');
    liveCard.style.setProperty('--accent', selectedAccent);
    liveCard.dataset.profileBackground = document.getElementById('decor-background').value;
    applyBannerLayout(document.getElementById('preview-live-banner'), {banner_position_x: document.getElementById('decor-banner-x').value, banner_position_y: document.getElementById('decor-banner-y').value, banner_fit: document.getElementById('decor-banner-fit').value});
}

function previewDecorFile(type) {
    const input = type === 'banner' ? document.getElementById('decor-banner') : document.getElementById('decor-avatar-file');
    const nameLabel = type === 'banner' ? document.getElementById('banner-file-name') : document.getElementById('avatar-file-name');
    const previewEl = type === 'banner' ? document.getElementById('preview-live-banner') : document.getElementById('preview-live-avatar');

    if (input.files && input.files[0]) {
        const file = input.files[0];
        nameLabel.textContent = file.name;

        const reader = new FileReader();
        reader.onload = (e) => {
            if (type === 'banner') {
                previewEl.style.backgroundImage = `url(${e.target.result})`;
            } else {
                previewEl.textContent = '';
                previewEl.style.backgroundImage = `url(${e.target.result})`;
            }
        };
        reader.readAsDataURL(file);
    }
}

async function saveDecor() {
    const btn = document.getElementById('btn-save-decor');
    const btnText = document.getElementById('btn-save-decor-text');

    if (btn.disabled) return;
    btn.disabled = true;
    btn.classList.add('loading');
    btnText.textContent = "Salvando...";

    const bannerInput = document.getElementById('decor-banner');
    const avatarInput = document.getElementById('decor-avatar-file');

    const formData = new FormData();
    formData.append('action', 'save_decor');
    formData.append('frame', selectedFrame);
    formData.append('effect', selectedEffect);
    formData.append('accent', selectedAccent);
    formData.append('banner_position_x', document.getElementById('decor-banner-x').value);
    formData.append('banner_position_y', document.getElementById('decor-banner-y').value);
    formData.append('banner_fit', document.getElementById('decor-banner-fit').value);
    formData.append('profile_background', document.getElementById('decor-background').value);

    if (bannerInput.files && bannerInput.files[0]) {
        formData.append('banner', bannerInput.files[0]);
    }
    if (avatarInput.files && avatarInput.files[0]) {
        formData.append('avatar', avatarInput.files[0]);
    }

    try {
        const res = await fetch('api.php', { method: 'POST', body: formData });
        const data = await res.json();

        if (data.success) {
            showToast('Decoração aplicada com sucesso!');
            closeModals();
            await loadProfileData();
        } else {
            showToast(data.message, 'error');
        }
    } catch (e) {
        showToast('Erro de rede ao salvar decoração.', 'error');
    } finally {
        btn.disabled = false;
        btn.classList.remove('loading');
        btnText.textContent = "Salvar Decoração";
    }
}

async function removeDecor() {
    if (!confirm('Deseja mesmo remover todas as decorações premium?')) return;

    try {
        const res = await fetch('api.php?action=remove_decor');
        const data = await res.json();
        if (data.success) {
            showToast('Decorações removidas.');
            closeModals();
            await loadProfileData();
        } else {
            showToast(data.message, 'error');
        }
    } catch (e) {
        showToast('Erro de rede.', 'error');
    }
}

/* ---------- PERSONAGENS ---------- */
let activeCharSlot = null;

function openCharModal(slotIndex, charData = null) {
    activeCharSlot = slotIndex;
    document.getElementById('char-modal-title').innerText = charData ? 'Editar Personagem' : 'Adicionar Personagem';
    document.getElementById('char-name').value = charData ? charData.character_name : '';
    document.getElementById('char-reason').value = charData ? charData.work_origin : '';
    document.getElementById('char-image').value = '';

    if (charData) {
        document.getElementById('btn-delete-char').style.display = 'inline-flex';
    } else {
        document.getElementById('btn-delete-char').style.display = 'none';
    }

    showProfileModal('modal-character');
}

async function saveCharacter() {
    const button = document.querySelector('#modal-character .btn-submit');
    if (button.disabled) return;
    const name = document.getElementById('char-name').value.trim();
    const reason = document.getElementById('char-reason').value.trim();
    const imageInput = document.getElementById('char-image');

    if (!name) {
        showToast('Escreva o nome do personagem.', 'error');
        return;
    }

    const formData = new FormData();
    formData.append('action', 'save_character');
    formData.append('slot_position', activeCharSlot);
    formData.append('name', name);
    formData.append('work', reason);

    if (imageInput.files && imageInput.files[0]) {
        formData.append('char_image', imageInput.files[0]);
    } else {
        const char = (localProfileData.top_characters || []).find(c => parseInt(c.slot_position) === activeCharSlot);
        if (!char) {
            showToast('Selecione uma imagem para o personagem.', 'error');
            return;
        }
    }

    button.disabled = true;
    button.textContent = 'Salvando...';
    try {
        const res = await fetch('api.php', { method: 'POST', body: formData });
        const data = await res.json();
        if (data.success) {
            showToast('Personagem salvo!');
            closeModals();
            await loadProfileData();
        } else {
            showToast(data.message, 'error');
        }
    } catch (e) {
        showToast('Erro ao salvar personagem.', 'error');
    } finally {
        button.disabled = false;
        button.textContent = 'Salvar personagem';
    }
}

async function deleteCharacter() {
    if (!confirm('Deseja excluir este personagem do slot?')) return;

    const formData = new FormData();
    formData.append('action', 'delete_character');
    formData.append('slot_position', activeCharSlot);

    try {
        const res = await fetch('api.php', { method: 'POST', body: formData });
        const data = await res.json();
        if (data.success) {
            showToast('Personagem removido.');
            closeModals();
            await loadProfileData();
        } else {
            showToast(data.message || 'Não foi possível remover o personagem.', 'error');
        }
    } catch (e) {
        showToast('Erro de conexão.', 'error');
    }
}

function closeModals() {
    document.querySelectorAll('.modal-overlay').forEach(m => m.style.display = 'none');
    document.body.classList.remove('modal-open');
    modalReturnFocus?.focus({preventScroll: true});
}

document.querySelectorAll('.modal-overlay').forEach(m => {
    m.addEventListener('click', (e) => { if (e.target === m) closeModals(); });
});
document.querySelectorAll('.modal-content').forEach(c => {
    c.addEventListener('click', (e) => { e.stopPropagation(); });
});

let modalReturnFocus = null;
function showProfileModal(id) {
    modalReturnFocus = document.activeElement;
    const modal = document.getElementById(id);
    modal.style.display = 'flex';
    modal.setAttribute('aria-label', modal.querySelector('h3').textContent);
    document.body.classList.add('modal-open');
    modal.focus();
}
document.addEventListener('keydown', event => {
    const modal = [...document.querySelectorAll('.modal-overlay')].find(el => el.style.display === 'flex');
    if (!modal) return;
    if (event.key === 'Escape') closeModals();
    if (event.key === 'Tab') {
        const controls = [...modal.querySelectorAll('button, input, textarea, select, a[href]')].filter(el => !el.disabled && el.getClientRects().length);
        const first = controls[0], last = controls[controls.length - 1];
        if (event.shiftKey && (document.activeElement === first || document.activeElement === modal)) { event.preventDefault(); last?.focus(); }
        else if (!event.shiftKey && (document.activeElement === last || document.activeElement === modal)) { event.preventDefault(); first?.focus(); }
    }
});
