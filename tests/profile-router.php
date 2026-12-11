<?php
// Emulates Apache's existing guarded HTML routes for the isolated PHP test server.
$path = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH);
if (preg_match('~^/(index|favoritos|filme|perfil|ator|admin)\.html$~', $path, $match)) {
    $_GET['page'] = $match[1];
    require dirname(__DIR__) . '/page_guard.php';
    return true;
}
return false;
