<?php
// Proteção e verificação de autenticação de páginas
if (session_status() === PHP_SESSION_NONE) {
    session_set_cookie_params([
        'lifetime' => 0,
        'path' => '/',
        'secure' => false,
        'httponly' => true,
        'samesite' => 'Lax'
    ]);
    session_start();
}

function isAuthenticated() {
    return isset($_SESSION['user_id']) && !empty($_SESSION['user_id']);
}

function requireAuthOrRedirect($loginPage = 'login.html') {
    if (!isAuthenticated()) {
        header("Location: " . $loginPage);
        exit;
    }
}
