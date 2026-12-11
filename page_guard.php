<?php
// Script de roteamento e proteção de páginas HTML
require_once __DIR__ . '/auth_check.php';

$page = $_GET['page'] ?? '';
$allowedPages = [
    'index' => 'index.html',
    'favoritos' => 'favoritos.html',
    'filme' => 'filme.html',
    'perfil' => 'perfil.html',
    'ator' => 'ator.html',
    'admin' => 'admin.html'
];

if (!isset($allowedPages[$page])) {
    header("HTTP/1.0 404 Not Found");
    echo "Página não encontrada.";
    exit;
}

if (!isAuthenticated()) {
    header("Location: login.html");
    exit;
}

$file = __DIR__ . '/' . $allowedPages[$page];
if (file_exists($file)) {
    header("Content-Type: text/html; charset=UTF-8");
    readfile($file);
    exit;
} else {
    header("HTTP/1.0 404 Not Found");
    echo "Arquivo não encontrado.";
    exit;
}
