<?php
// Used only by profile.integration.cjs. Never points the application at the real database.
$name = $argv[1] ?? '';
if (!preg_match('/^notecine_test_[a-f0-9]{12}$/', $name)) exit(2);
$pdo = new PDO('mysql:host=127.0.0.1;charset=utf8mb4', 'root', '', [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
if (($argv[2] ?? '') === 'cleanup') {
    $pdo->exec("DROP DATABASE IF EXISTS `$name`");
    exit;
}
$pdo->exec("CREATE DATABASE `$name` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci");
foreach (['users', 'favorites', 'top_movies', 'top_characters', 'reviews', 'movie_ratings', 'review_likes'] as $table) {
    $pdo->exec("CREATE TABLE `$name`.`$table` LIKE filmezim.`$table`");
}
$pdo->exec("USE `$name`");
require_once dirname(__DIR__) . '/profile_schema.php';
ensureProfileSchema($pdo);
$hash = password_hash(getenv('NOTECINE_TEST_PASSWORD'), PASSWORD_DEFAULT);
$stmt = $pdo->prepare("INSERT INTO users (id, username, email, password_hash, role, status, bio, display_name) VALUES (?, ?, ?, ?, ?, 'approved', ?, ?)");
foreach ([[1,'perfil_teste','admin','Uma coleção de histórias, outros mundos e personagens inesquecíveis.','Perfil de teste'],[2,'visitante_teste','user','','Visitante'],[3,'premium_teste','cinefilo','','Cinéfilo'],[4,'plus_teste','nitro','','Plus']] as $u) {
    $stmt->execute([$u[0],$u[1],$u[1].'@example.invalid',$hash,$u[2],$u[3],$u[4]]);
}
// Reuse public catalog artwork already in the project; no production row is modified.
$source = $pdo->query("SELECT avatar_url, banner_url, avatar_frame FROM filmezim.users WHERE banner_url IS NOT NULL ORDER BY id LIMIT 1")->fetch(PDO::FETCH_ASSOC);
if ($source) {
    $stmt = $pdo->prepare('UPDATE users SET avatar_url = ?, banner_url = ?, avatar_frame = ? WHERE id = 1');
    $stmt->execute([$source['avatar_url'], $source['banner_url'], $source['avatar_frame']]);
}
$movies = $pdo->query('SELECT movie_id, MAX(title) AS title, MAX(poster_url) AS poster_url, MAX(media_type) AS media_type FROM filmezim.top_movies GROUP BY movie_id LIMIT 6')->fetchAll(PDO::FETCH_ASSOC);
foreach ($movies as $index => $m) {
    $stmt = $pdo->prepare('INSERT INTO top_movies (user_id, movie_id, title, poster_url, media_type, slot_position) VALUES (1, ?, ?, ?, ?, ?)');
    $stmt->execute([$m['movie_id'],$m['title'],$m['poster_url'],$m['media_type'],$index + 1]);
}
$characters = $pdo->query('SELECT character_name, work_origin, image_url FROM filmezim.top_characters ORDER BY id LIMIT 3')->fetchAll(PDO::FETCH_ASSOC);
foreach ($characters as $index => $c) {
    $stmt = $pdo->prepare('INSERT INTO top_characters (user_id, slot_position, character_name, work_origin, image_url) VALUES (1, ?, ?, ?, ?)');
    $stmt->execute([$index * 3, $c['character_name'], $c['work_origin'], $c['image_url']]);
}
if ($movies) {
    $id = $movies[0]['movie_id'];
    $stmt = $pdo->prepare("INSERT INTO reviews (user_id, movie_id, rating, title, review_text) VALUES (1, ?, 8.5, 'Uma história que permanece', 'Registro exclusivo da base de testes. Uma perspectiva sobre as imagens, os personagens e o ritmo desta obra.')");
    $stmt->execute([$id]);
    $stmt = $pdo->prepare('INSERT INTO movie_ratings (user_id, movie_id, rating) VALUES (1, ?, 9.0)');
    $stmt->execute([$id]);
    $stmt = $pdo->prepare('INSERT INTO favorites (user_id, movie_id, title, poster_url, media_type) VALUES (1, ?, ?, ?, ?)');
    $m = $movies[0]; $stmt->execute([$id, $m['title'], $m['poster_url'], $m['media_type']]);
}
echo json_encode(['movies' => count($movies), 'characters' => count($characters)]);
