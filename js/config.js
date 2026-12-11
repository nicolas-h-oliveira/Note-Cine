/* Note Cine - Configurações globais */
const NOTE_CINE = {
    API_KEY: window.NOTECINE_TMDB_KEY || "",
    BASE_URL: 'https://api.themoviedb.org/3',
    IMG_W500: 'https://image.tmdb.org/t/p/w500',
    IMG_W342: 'https://image.tmdb.org/t/p/w342',
    IMG_W780: 'https://image.tmdb.org/t/p/w780',
    LANG: 'pt-BR',
    DEBOUNCE_MS: 280,
    CACHE_TTL: 5 * 60 * 1000,
    ITEMS_PER_PAGE: 20,
    SKELETON_COUNT: 8,
    STORAGE_USER: 'cineaura_user'
};

const CINEAURA = NOTE_CINE;

function getSessionUser() {
    try {
        return JSON.parse(localStorage.getItem(NOTE_CINE.STORAGE_USER));
    } catch {
        return null;
    }
}

function requireAuth() {
    const user = getSessionUser();
    if (!user) {
        window.location.href = 'login.html';
        return null;
    }
    syncSession();
    return user;
}

async function syncSession() {
    try {
        const res = await fetch('api.php?action=get_current_user', { credentials: 'same-origin' });
        const data = await res.json();
        if (data.success && data.user) {
            const oldUser = getSessionUser();
            localStorage.setItem(NOTE_CINE.STORAGE_USER, JSON.stringify(data.user));
            if (oldUser && oldUser.role !== data.user.role) {
                const badge = document.getElementById('user-role');
                if (badge) {
                    badge.innerText = NoteCinePlans.roleBadgeText(data.user.role);
                }
                window.dispatchEvent(new CustomEvent('userRoleChanged', { detail: data.user.role }));
            }
        } else {
            localStorage.removeItem(NOTE_CINE.STORAGE_USER);
            window.location.href = 'login.html';
        }
    } catch (e) {
        console.warn('Erro ao sincronizar sessão:', e);
    }
}

function logoutUser() {
    try {
        fetch('api.php?action=logout', { credentials: 'same-origin' }).finally(() => {
            localStorage.removeItem(NOTE_CINE.STORAGE_USER);
            window.location.href = 'login.html';
        });
    } catch (e) {
        localStorage.removeItem(NOTE_CINE.STORAGE_USER);
        window.location.href = 'login.html';
    }
}

function goBack() {
    if (window.history.length > 1) {
        window.history.back();
    } else {
        window.location.href = 'index.html';
    }
}

function openMovieDetails(id, mediaType = 'movie') {
    const raw = String(mediaType || 'movie').toLowerCase();
    const type = (raw === 'tv' || raw === 'serie' || raw === 'anime') ? 'tv' : 'movie';
    window.location.href = `filme.html?id=${encodeURIComponent(id)}&type=${encodeURIComponent(type)}`;
}
