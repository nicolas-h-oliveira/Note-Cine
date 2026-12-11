<?php
require_once __DIR__ . '/auth_check.php';

// Se não autenticado, redireciona diretamente no backend para login.html
if (!isAuthenticated()) {
    header('Location: login.html');
    exit;
}

// Se autenticado, serve a página principal
readfile(__DIR__ . '/index.html');
exit;
